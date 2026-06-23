import type { FastifyInstance } from 'fastify';
import { GeofenceRequestSchema } from '@ipintel/shared';
import { GeofenceService } from '../services/geofence/geofence-service.js';
import type { TorPool } from '../services/geofence/tor-pool.js';
import type { RegionFetcher } from '../services/geofence/types.js';
import { apiKeyAuth } from '../middleware/api-key-auth.js';
import { logger } from '../config/logger.js';

export interface GeofenceRouteOptions {
  pool: TorPool;
  buildTorFetcher: (code: string) => RegionFetcher;
  defaultRegions: string[];
  overallTimeoutMs: number;
}

export async function geofenceRoutes(
  fastify: FastifyInstance,
  options: GeofenceRouteOptions
): Promise<void> {
  const { pool, buildTorFetcher, defaultRegions, overallTimeoutMs } = options;

  fastify.addHook('preHandler', apiKeyAuth);

  fastify.get('/geofence/regions', {
    schema: {
      description: 'List Tor-pool regions and their current health',
      tags: ['geofence'],
    },
    handler: async (_request, reply) => {
      return reply.send({ regions: pool.listRegions() });
    },
  });

  fastify.post<{ Body: unknown }>('/geofence/stream', {
    schema: {
      description: 'Geofence URL check via SSE',
      tags: ['geofence'],
      body: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string', description: 'Target URL (http/https)' },
          regions: {
            type: 'array',
            items: { type: 'string', minLength: 2, maxLength: 2 },
            description: 'Optional list of ISO-3166-1 alpha-2 country codes',
          },
        },
      },
    },
    handler: async (request, reply) => {
      const parsed = GeofenceRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Validation error',
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0]?.message ?? 'Invalid request body',
        });
      }

      const { url, regions: requestedRegions } = parsed.data;

      const healthyCodes = new Set(pool.getHealthyRegions().map((r) => r.code));
      const targetCodes = (requestedRegions ?? defaultRegions)
        .map((c) => c.toLowerCase())
        .filter((c) => healthyCodes.has(c));

      const torFetchers = targetCodes.map((code) => buildTorFetcher(code));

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

      const sendEvent = (eventType: string, data: unknown): void => {
        if (clientDisconnected) return;
        try {
          raw.write(`data: ${JSON.stringify({ event: eventType, ...Object(data) })}\n\n`);
        } catch {
          clientDisconnected = true;
        }
      };

      const heartbeat = setInterval(() => {
        if (clientDisconnected) return;
        try { raw.write(':heartbeat\n\n'); } catch { clientDisconnected = true; }
      }, 15_000);

      try {
        const service = new GeofenceService({
          regions: torFetchers,
          overallTimeoutMs,
        });
        await service.run(url, (type, data) => sendEvent(type, data), abortController.signal);
      } catch (err) {
        logger.error({ err, url }, 'Geofence stream failed');
        sendEvent('error', { error: err instanceof Error ? err.message : 'unknown error' });
      } finally {
        clearInterval(heartbeat);
        try { raw.end(); } catch { /* ignore */ }
      }
      return reply.hijack();
    },
  });
}
