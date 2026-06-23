import type { FastifyInstance } from 'fastify';
import { ReverseDnsRequestSchema } from '@ipintel/shared';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';
import { ReverseDnsService } from '../services/reverse-dns-service.js';
import { validateAndNormalizeIp, isValidationError } from '../utils/ip-validation.js';
import { apiKeyAuth } from '../middleware/api-key-auth.js';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';

/** Per-request cap for the standard (non-streaming) endpoint */
const STANDARD_MAX_IPS = 100;

// ── Validation helper ─────────────────────────────────────────────────────────

interface ValidateResult {
  validIps: string[];
  rejectedResults: ReverseDnsResult[];
}

/**
 * Validate each IP in the list.
 *
 * - Valid public IPs are normalised and collected in `validIps`.
 * - Private / reserved / malformed IPs are turned into per-IP error results
 *   and collected in `rejectedResults` so the caller can merge them back into
 *   the response without rejecting the whole request.
 */
function validateIps(ips: string[]): ValidateResult {
  const validIps: string[] = [];
  const rejectedResults: ReverseDnsResult[] = [];

  for (const raw of ips) {
    try {
      const normalised = validateAndNormalizeIp(raw);
      validIps.push(normalised);
    } catch (err) {
      const message = isValidationError(err)
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Invalid IP address';

      rejectedResults.push({
        ip: raw,
        hostnames: null,
        primaryHostname: null,
        forwardConfirmed: false,
        forwardResolvedIps: null,
        status: 'error',
        error: message,
        responseTimeMs: 0,
        cached: false,
      });
    }
  }

  return { validIps, rejectedResults };
}

// ── Route plugin ──────────────────────────────────────────────────────────────

export async function reverseDnsRoutes(fastify: FastifyInstance): Promise<void> {
  const service = new ReverseDnsService();
  await service.connect();

  fastify.addHook('onClose', async () => {
    await service.disconnect();
  });

  // Apply API key authentication to all routes in this plugin
  fastify.addHook('preHandler', apiKeyAuth);

  // ── POST /reverse-dns (standard, ≤100 IPs) ────────────────────────────────

  fastify.post<{ Body: unknown }>('/reverse-dns', {
    schema: {
      description: 'Perform reverse DNS (PTR) lookups for up to 100 IP addresses',
      tags: ['reverseDns'],
      body: {
        type: 'object',
        required: ['ips'],
        properties: {
          ips: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            description: 'Array of IP addresses to look up (max 100)',
          },
        },
      },
    },
    handler: async (request, reply) => {
      // 1. Parse & validate body with Zod
      const parsed = ReverseDnsRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Validation error',
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0]?.message ?? 'Invalid request body',
        });
      }

      const { ips: rawIps } = parsed.data;

      // 2. Validate individual IPs — invalids become per-IP error results
      const { validIps: allValidIps, rejectedResults } = validateIps(rawIps);

      // 3. Deduplicate
      const uniqueIps = [...new Set(allValidIps)];

      // 4. Reject if no valid IPs remain
      if (uniqueIps.length === 0) {
        return reply.code(400).send({
          error: 'No valid IPs',
          code: 'NO_VALID_IPS',
          message: 'All submitted IP addresses were invalid, private, or reserved.',
        });
      }

      // 5. Reject if over the standard endpoint cap
      if (uniqueIps.length > STANDARD_MAX_IPS) {
        return reply.code(413).send({
          error: 'Too many IPs',
          code: 'TOO_MANY_IPS',
          message: `The standard endpoint accepts at most ${STANDARD_MAX_IPS} unique IPs. Use POST /reverse-dns/stream for larger batches.`,
        });
      }

      // 6. Resolve
      try {
        const { results: resolved, summary: partialSummary } =
          await service.resolveBatch(uniqueIps);

        // 7. Merge rejected results back in
        const allResults: ReverseDnsResult[] = [...rejectedResults, ...resolved];

        // 8. Rebuild summary to include rejected results
        const summary: ReverseDnsSummary = {
          total: allResults.length,
          resolved: partialSummary.resolved,
          noRecord: partialSummary.noRecord,
          timedOut: partialSummary.timedOut,
          errored: partialSummary.errored + rejectedResults.length,
          cached: partialSummary.cached,
          processingTimeMs: partialSummary.processingTimeMs,
        };

        // 9. Set X-Cache header
        let cacheHeader: 'HIT' | 'MISS' | 'PARTIAL' = 'MISS';
        if (summary.cached === resolved.length && resolved.length > 0) {
          cacheHeader = 'HIT';
        } else if (summary.cached > 0) {
          cacheHeader = 'PARTIAL';
        }
        reply.header('X-Cache', cacheHeader);

        return reply.code(200).send({ results: allResults, summary });
      } catch (err) {
        logger.error({ err }, 'Reverse DNS batch lookup failed');
        return reply.code(500).send({
          error: 'Internal server error',
          code: 'INTERNAL_ERROR',
          message: 'An error occurred during reverse DNS lookup.',
        });
      }
    },
  });

  // ── POST /reverse-dns/stream (SSE, up to config.reverseDnsMaxIps) ─────────

  fastify.post<{ Body: unknown }>('/reverse-dns/stream', {
    schema: {
      description: 'Stream reverse DNS (PTR) lookups via Server-Sent Events (up to 10,000 IPs)',
      tags: ['reverseDns'],
      body: {
        type: 'object',
        required: ['ips'],
        properties: {
          ips: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            description: 'Array of IP addresses to look up',
          },
        },
      },
    },
    handler: async (request, reply) => {
      // 1. Parse & validate body with Zod
      const parsed = ReverseDnsRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Validation error',
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0]?.message ?? 'Invalid request body',
        });
      }

      const { ips: rawIps } = parsed.data;

      // 2. Validate individual IPs
      const { validIps: allValidIps, rejectedResults } = validateIps(rawIps);
      const uniqueIps = [...new Set(allValidIps)];

      // 3. Reject if no valid IPs
      if (uniqueIps.length === 0) {
        return reply.code(400).send({
          error: 'No valid IPs',
          code: 'NO_VALID_IPS',
          message: 'All submitted IP addresses were invalid, private, or reserved.',
        });
      }

      // 4. Reject if over max IPs limit
      if (uniqueIps.length > config.reverseDnsMaxIps) {
        return reply.code(413).send({
          error: 'Too many IPs',
          code: 'TOO_MANY_IPS',
          message: `Maximum ${config.reverseDnsMaxIps} unique IPs allowed per streaming request.`,
        });
      }

      // 5. Set SSE headers
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const raw = reply.raw;
      let clientDisconnected = false;

      const abortController = new AbortController();
      request.raw.on('close', () => {
        clientDisconnected = true;
        abortController.abort();
      });

      let streamEnded = false;
      const endStream = () => {
        if (streamEnded || raw.writableEnded) return;
        streamEnded = true;
        try { raw.end(); } catch { /* ignore */ }
      };

      const sendEvent = (eventType: string, data: unknown): void => {
        if (clientDisconnected) return;
        try {
          raw.write(`data: ${JSON.stringify({ event: eventType, ...Object(data) })}\n\n`);
        } catch {
          clientDisconnected = true;
        }
      };

      // Heartbeat every 15 seconds to keep the connection alive
      const heartbeatInterval = setInterval(() => {
        if (clientDisconnected) return;
        try {
          raw.write(':heartbeat\n\n');
        } catch {
          clientDisconnected = true;
        }
      }, 15_000);

      // Stream timeout
      let streamTimedOut = false;
      const streamTimeout = setTimeout(() => {
        streamTimedOut = true;
        clientDisconnected = true;
        abortController.abort();
        try {
          raw.write(
            `data: ${JSON.stringify({ event: 'dns_error', error: 'Stream timeout exceeded' })}\n\n`
          );
        } catch {
          // ignore
        }
        endStream();
      }, config.reverseDnsStreamTimeoutMs);

      try {
        // 6. Emit dns_start BEFORE rejected results
        sendEvent('dns_start', {
          total: uniqueIps.length + rejectedResults.length,
          validTotal: uniqueIps.length,
          rejectedTotal: rejectedResults.length,
        });

        // 7. Emit rejected results immediately
        for (const rejected of rejectedResults) {
          sendEvent('dns_result', rejected);
        }

        // 8. Stream valid IP lookups
        const summary = await service.resolveStream(
          uniqueIps,
          (result) => {
            if (!streamTimedOut) {
              sendEvent('dns_result', result);
            }
          },
          abortController.signal
        );

        if (!streamTimedOut && !clientDisconnected) {
          // Augment summary with rejected counts
          const augmented: ReverseDnsSummary = {
            total: summary.total + rejectedResults.length,
            resolved: summary.resolved,
            noRecord: summary.noRecord,
            timedOut: summary.timedOut,
            errored: summary.errored + rejectedResults.length,
            cached: summary.cached,
            processingTimeMs: summary.processingTimeMs,
          };
          sendEvent('dns_complete', augmented);
        }

        endStream();
      } catch (err) {
        logger.error({ err }, 'Reverse DNS stream failed');
        if (!clientDisconnected && !streamTimedOut) {
          sendEvent('dns_error', {
            error: err instanceof Error ? err.message : 'Unknown error',
          });
        }
        endStream();
      } finally {
        clearInterval(heartbeatInterval);
        clearTimeout(streamTimeout);
      }

      return reply.hijack();
    },
  });
}
