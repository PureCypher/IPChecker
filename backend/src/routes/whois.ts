import type { FastifyInstance } from 'fastify';
import type { CacheService } from '../services/cache.js';
import type { LLMAnalysisService } from '../services/llm-analysis.js';
import { WhoisService, WhoisValidationError } from '../services/whois-service.js';
import type { WhoisResponse } from '@ipintel/shared';
import { getEnvNumber } from '../utils/helpers.js';
import { generateRequestId } from '../utils/helpers.js';
import { apiKeyAuth } from '../middleware/api-key-auth.js';
import { logger } from '../config/logger.js';

const WHOIS_CACHE_TTL_SECONDS = getEnvNumber('WHOIS_CACHE_TTL_SECONDS', 86400);
const WHOIS_LLM_CACHE_TTL_SECONDS = getEnvNumber('WHOIS_LLM_CACHE_TTL_SECONDS', 21600);

function whoisCacheKey(target: string): string {
  return `ipintel:whois:v1:${target}`;
}

function whoisLlmCacheKey(target: string): string {
  return `ipintel:whois-llm:v1:${target}`;
}

interface WhoisRouteOptions {
  cacheService: CacheService;
  llmService: LLMAnalysisService;
}

export async function whoisRoutes(
  fastify: FastifyInstance,
  options: WhoisRouteOptions
) {
  const { cacheService, llmService } = options;
  const whoisService = new WhoisService(llmService);

  fastify.addHook('preHandler', apiKeyAuth);

  fastify.get<{
    Querystring: { target?: string };
  }>('/whois', {
    schema: {
      description: 'WHOIS lookup with optional LLM analysis for IPs and domains',
      tags: ['whois'],
      querystring: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description: 'IPv4, IPv6, or domain name to look up',
          },
        },
      },
    },
    handler: async (request, reply) => {
      const requestId = generateRequestId();
      const { target } = request.query;

      if (!target) {
        return reply.code(400).send({
          error: 'Query parameter "target" is required',
          code: 'MISSING_TARGET',
          timestamp: new Date().toISOString(),
          requestId,
        });
      }

      try {
        whoisService.validateTarget(target);
      } catch (error) {
        if (error instanceof WhoisValidationError) {
          return reply.code(400).send({
            error: error.message,
            code: error.code,
            timestamp: new Date().toISOString(),
            requestId,
          });
        }
        throw error;
      }

      const normalized = whoisService.normalizeTarget(target);
      reply.header('Cache-Control', 'no-store');

      // Check WHOIS cache
      try {
        const cachedWhois = await cacheService.getByKey<WhoisResponse>(whoisCacheKey(normalized));
        if (cachedWhois) {
          const cachedLlm = await cacheService.getByKey(whoisLlmCacheKey(normalized));
          if (cachedLlm) {
            reply.header('X-Cache', 'HIT');
            return reply.code(200).send({
              target: cachedWhois.target,
              whoisData: cachedWhois.whoisData,
              rawWhois: cachedWhois.rawWhois,
              llmAnalysis: cachedLlm,
              cached: true,
              cachedAt: cachedWhois.cachedAt,
            });
          }

          // WHOIS cached but LLM expired — re-run LLM only
          const llmAnalysis = await whoisService.analyseWithLlm({
            target: cachedWhois.target,
            whoisData: cachedWhois.whoisData,
            rawWhois: cachedWhois.rawWhois,
            fetchedAt: cachedWhois.cachedAt ?? new Date().toISOString(),
          });

          if (llmAnalysis) {
            cacheService
              .setByKey(whoisLlmCacheKey(normalized), llmAnalysis, WHOIS_LLM_CACHE_TTL_SECONDS)
              .catch((err) => logger.warn({ err }, 'Failed to cache WHOIS LLM result'));
          }

          reply.header('X-Cache', 'HIT');
          return reply.code(200).send({
            target: cachedWhois.target,
            whoisData: cachedWhois.whoisData,
            rawWhois: cachedWhois.rawWhois,
            llmAnalysis,
            cached: true,
            cachedAt: cachedWhois.cachedAt,
          });
        }
      } catch (cacheError) {
        logger.warn({ cacheError }, 'WHOIS cache read failed, proceeding with live lookup');
      }

      // Live WHOIS lookup
      const whoisResult = await whoisService.fetchWhois(normalized);

      let llmAnalysis = null;
      let llmError: string | undefined;
      if (!whoisResult.whoisError) {
        try {
          llmAnalysis = await whoisService.analyseWithLlm(whoisResult);
        } catch (error) {
          llmError = error instanceof Error ? error.message : 'LLM analysis failed';
          logger.warn({ error, target: normalized }, 'WHOIS LLM analysis failed');
        }
      }

      const now = new Date().toISOString();

      const response: WhoisResponse = {
        target: normalized,
        whoisData: whoisResult.whoisData,
        rawWhois: whoisResult.rawWhois,
        llmAnalysis,
        whoisError: whoisResult.whoisError,
        llmError,
        cached: false,
        cachedAt: now,
      };

      // Cache results
      try {
        await cacheService.setByKey(whoisCacheKey(normalized), response, WHOIS_CACHE_TTL_SECONDS);

        if (llmAnalysis) {
          await cacheService.setByKey(
            whoisLlmCacheKey(normalized),
            llmAnalysis,
            WHOIS_LLM_CACHE_TTL_SECONDS
          );
        }
      } catch (cacheError) {
        logger.warn({ cacheError }, 'Failed to write WHOIS cache');
      }

      reply.header('X-Cache', 'MISS');
      return reply.code(200).send(response);
    },
  });
}
