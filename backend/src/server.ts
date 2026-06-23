import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import fastifyApiReference from '@scalar/fastify-api-reference';
import { config } from './config/env.js';
import { buildGlobalRateLimitOptions } from './config/rate-limit.js';
import { initSentry, captureException, addBreadcrumb } from './config/sentry.js';
import { getRedisClient } from './utils/redis-client.js';
import { adminKeyPreHandler } from './middleware/admin-key-auth.js';
import { IpLookupService } from './services/ip-lookup.js';
import { lookupRoutes } from './routes/lookup.js';
import { healthRoutes } from './routes/health.js';
import { adminRoutes } from './routes/admin.js';
import { statsRoutes } from './routes/stats.js';
import { streamingLookupRoutes } from './routes/streaming-lookup.js';
import { whoisRoutes } from './routes/whois.js';
import { reverseDnsRoutes } from './routes/reverse-dns.js';
import { geofenceRoutes } from './routes/geofence.js';
import { TorPool } from './services/geofence/tor-pool.js';
import { TorFetcher } from './services/geofence/tor-fetcher.js';
import { metricsRoutes } from './routes/metrics.js';
import { metrics } from './utils/metrics.js';
import { logger } from './config/logger.js';
import { stripSensitiveQuery } from './utils/scrub.js';
import type { FastifyBaseLogger } from 'fastify';
import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Main server application
 */
async function main() {
  const startTime = Date.now();

  // Initialize Sentry early, before anything else
  await initSentry();

  // Initialize Fastify
  const fastify = Fastify({
    logger: logger as unknown as FastifyBaseLogger,
    requestIdLogLabel: 'reqId',
    disableRequestLogging: false,
    trustProxy: true,
  });

  // Initialize IP Lookup Service
  const ipLookupService = new IpLookupService();
  await ipLookupService.initialize();

  // CORS
  const corsOrigin: boolean | string[] = (() => {
    if (config.nodeEnv === 'production') {
      if (config.corsOrigin) {
        return config.corsOrigin.split(',').map((o) => o.trim());
      }
      fastify.log.warn(
        'CORS_ORIGIN is not set in production — CORS is disabled. Set CORS_ORIGIN to allow cross-origin requests.'
      );
      return false;
    }
    return true; // Allow all origins in development
  })();

  await fastify.register(cors, {
    origin: corsOrigin,
    // credentials must only be true when the origin is an explicit allowlist (never with origin:true).
    // In dev corsOrigin is `true` (reflect-all), so we set credentials to false there to avoid
    // sending Access-Control-Allow-Credentials alongside a wildcard-equivalent reflection.
    // In production corsOrigin is either a string[] allowlist or false (disabled), so true is safe.
    credentials: corsOrigin !== true,
    methods: config.corsAllowedMethods,
    allowedHeaders: config.corsAllowedHeaders,
    maxAge: 86400,
  });

  // Rate Limiting (no hard ban; see config/rate-limit.ts)
  // When rateLimitRedisEnabled, share limits across replicas via the Redis singleton.
  // A construction error is non-fatal: we log a warning and fall back to in-memory.
  let rateLimitRedis: import('ioredis').default | undefined;
  if (config.rateLimitRedisEnabled) {
    try {
      rateLimitRedis = getRedisClient();
    } catch (err) {
      fastify.log.warn(
        { err },
        'Failed to obtain Redis client for rate limiting — falling back to in-memory store'
      );
    }
  }
  await fastify.register(rateLimit, buildGlobalRateLimitOptions(config, rateLimitRedis));

  // Swagger/OpenAPI
  await fastify.register(swagger, {
    openapi: {
      info: {
        title: config.appName,
        description:
          'Production-grade IP intelligence platform with multi-provider aggregation',
        version: config.appVersion,
      },
      servers: [
        {
          url: 'http://localhost:3000',
          description: 'Development server',
        },
      ],
      tags: [
        { name: 'lookup', description: 'IP lookup operations' },
        { name: 'health', description: 'Health check endpoints' },
        { name: 'admin', description: 'Admin operations (requires API key)' },
        { name: 'whois', description: 'WHOIS lookup with LLM analysis' },
        { name: 'reverseDns', description: 'Reverse DNS (PTR) resolution' },
      ],
      components: {
        securitySchemes: {
          adminKey: {
            type: 'apiKey',
            name: 'X-Admin-Key',
            in: 'header',
            description: 'Admin API key for protected endpoints',
          },
          apiKey: {
            type: 'apiKey',
            name: 'X-API-Key',
            in: 'header',
            description: 'API key for lookup endpoints (also accepted as ?api_key= query parameter)',
          },
        },
      },
    },
  });

  // Scalar API Documentation (modern alternative to Swagger UI)
  await fastify.register(fastifyApiReference, {
    routePrefix: '/api/docs',
    configuration: {
      title: `${config.appName} API`,
      theme: 'purple',
      darkMode: true,
      layout: 'modern',
    },
  });

  // Security headers
  fastify.addHook('onSend', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('X-XSS-Protection', '1; mode=block');
    reply.header(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains'
    );
    // CSP that allows map tiles, inline styles (for CSS-in-JS libraries like goober), and API connections
    reply.header(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'", // Required for CSS-in-JS (goober, etc.)
        "img-src 'self' data: https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com https://tile.openstreetmap.org blob:",
        "connect-src 'self' https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com",
        "font-src 'self' data:",
        "frame-ancestors 'none'",
      ].join('; ')
    );
  });

  // ---- Prometheus metrics hooks ----
  // Store request start time so we can compute duration in onResponse
  fastify.addHook('onRequest', async (request) => {
    (request as any).__metricsStart = process.hrtime.bigint();
  });

  fastify.addHook('onResponse', async (request, reply) => {
    const startNs: bigint | undefined = (request as any).__metricsStart;
    if (startNs !== undefined) {
      const durationSec =
        Number(process.hrtime.bigint() - startNs) / 1_000_000_000;

      // Normalise the path to avoid high-cardinality label explosion.
      // When routeOptions.url is absent (unmatched / 404 requests), use the constant
      // 'unmatched' rather than request.url to prevent raw-URL label cardinality blowup.
      const path = request.routeOptions?.url ?? 'unmatched';
      const method = request.method;
      const status = String(reply.statusCode);

      metrics.incCounter('ipintel_requests_total', { method, path, status });
      metrics.observeHistogram(
        'ipintel_request_duration_seconds',
        { method, path },
        durationSec
      );
    }
  });

  // ---- Sentry error handler ----
  fastify.setErrorHandler((error, request, reply) => {
    // Attach request context as a Sentry breadcrumb
    addBreadcrumb({
      category: 'http',
      message: `${request.method} ${stripSensitiveQuery(request.url)}`,
      level: 'error',
      data: {
        method: request.method,
        url: stripSensitiveQuery(request.url),
        ip: request.ip,
        statusCode: error.statusCode ?? 500,
      },
    });

    // Send the error to Sentry
    captureException(error, {
      method: request.method,
      url: stripSensitiveQuery(request.url),
      ip: request.ip,
    });

    // Let Fastify handle the HTTP response as normal
    const statusCode = error.statusCode ?? 500;
    request.log.error(error);
    reply.code(statusCode).send({
      error: error.name ?? 'Internal Server Error',
      code: (error as any).code ?? 'INTERNAL_ERROR',
      message:
        statusCode >= 500
          ? 'An internal server error occurred'
          : error.message,
    });
  });

  // Register routes
  await fastify.register(lookupRoutes, {
    prefix: '/api/v1',
    ipLookupService,
  });

  await fastify.register(healthRoutes, {
    prefix: '/api',
    ipLookupService,
    startTime,
  });

  await fastify.register(adminRoutes, {
    prefix: '/api/v1',
    ipLookupService,
  });

  await fastify.register(statsRoutes, {
    prefix: '/api/v1',
    ipLookupService,
  });

  await fastify.register(streamingLookupRoutes, {
    prefix: '/api/v1',
    ipLookupService,
  });

  // WHOIS route (uses shared cache and LLM services)
  const { CacheService: WhoisCacheServiceClass } = await import('./services/cache.js');
  const { LLMAnalysisService: WhoisLlmServiceClass } = await import('./services/llm-analysis.js');
  const whoisCacheService = new WhoisCacheServiceClass();
  await whoisCacheService.connect();
  const whoisLlmService = new WhoisLlmServiceClass();

  await fastify.register(whoisRoutes, {
    prefix: '/api/v1',
    cacheService: whoisCacheService,
    llmService: whoisLlmService,
  });

  // Reverse DNS routes
  await fastify.register(reverseDnsRoutes, { prefix: '/api/v1' });

  // Geofence URL check
  const torPool = new TorPool(config.geofence.torPool);
  await torPool.healthCheck();
  // Periodic re-check; do not block startup.
  const torHealthInterval = setInterval(() => {
    torPool.healthCheck().catch((err) =>
      logger.warn({ err }, 'TorPool health check failed')
    );
  }, config.geofence.healthCheckIntervalMs);
  fastify.addHook('onClose', async () => clearInterval(torHealthInterval));

  const buildTorFetcher = (code: string) => {
    const target = torPool.getSocksTarget(code);
    if (!target) {
      throw new Error(`No Tor target configured for region ${code}`);
    }
    return new TorFetcher(code, target, {
      fetchTimeoutMs: config.geofence.fetchTimeoutMs,
      bodyMaxBytes: config.geofence.bodyMaxBytes,
      maxRedirectHops: config.geofence.maxRedirectHops,
    });
  };

  await fastify.register(geofenceRoutes, {
    prefix: '/api/v1',
    pool: torPool,
    buildTorFetcher,
    defaultRegions: config.geofence.defaultRegions,
    overallTimeoutMs: config.geofence.overallTimeoutMs,
  });

  // Metrics endpoint — protected by admin key; no route prefix, exposed at /metrics.
  await fastify.register(async (scope) => {
    scope.addHook('preHandler', adminKeyPreHandler);
    await scope.register(metricsRoutes);
  });

  // Serve static frontend files in production
  if (config.nodeEnv === 'production') {
    try {
      const frontendPath = join(__dirname, '../../../../frontend/dist');
      const { default: fastifyStatic } = await import('@fastify/static');

      await fastify.register(fastifyStatic, {
        root: frontendPath,
        prefix: '/',
      });

      // Cache index.html at startup to avoid blocking readFileSync on every request
      const indexPath = join(frontendPath, 'index.html');
      let cachedIndexHtml: string | null = null;

      if (existsSync(indexPath)) {
        cachedIndexHtml = readFileSync(indexPath, 'utf-8');
        fastify.log.info('Cached index.html for SPA fallback');
      } else {
        fastify.log.warn(
          `index.html not found at ${indexPath} — SPA fallback will return 404 for non-API routes`
        );
      }

      // SPA fallback - serve index.html for all non-API routes
      fastify.setNotFoundHandler((request, reply) => {
        if (request.url.startsWith('/api')) {
          reply.code(404).send({
            error: 'Not Found',
            code: 'NOT_FOUND',
            message: 'The requested endpoint does not exist',
          });
        } else if (cachedIndexHtml) {
          reply.type('text/html').send(cachedIndexHtml);
        } else {
          reply.code(404).send({
            error: 'Not Found',
            code: 'NOT_FOUND',
            message: 'Frontend is not available',
          });
        }
      });
    } catch (error) {
      fastify.log.warn('Frontend files not found, serving API only');
    }
  }

  // Graceful shutdown
  const shutdown = async () => {
    fastify.log.info('Shutting down gracefully...');
    await ipLookupService.shutdown();
    await whoisCacheService.disconnect();
    await fastify.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  // Start server
  try {
    await fastify.listen({
      port: config.port,
      host: config.host,
    });

    fastify.log.info(`Server listening on http://${config.host}:${config.port}`);
    fastify.log.info(`API Documentation: http://${config.host}:${config.port}/api/docs`);
  } catch (error) {
    fastify.log.error(error);
    process.exit(1);
  }
}

// Run server
main().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
