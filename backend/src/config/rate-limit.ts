import type Redis from 'ioredis';
import type { Config } from './env.js';

/**
 * Global rate-limit plugin options.
 * No `ban`: exceeding the window returns a recoverable 429, never a hard 403.
 *
 * @param config - Application configuration.
 * @param redis  - Optional shared ioredis instance. When provided, @fastify/rate-limit
 *                 uses it as the backing store so limits are enforced cluster-wide.
 *                 When omitted, @fastify/rate-limit falls back to its in-memory store.
 */
export function buildGlobalRateLimitOptions(config: Config, redis?: Redis) {
  return {
    global: true,
    max: config.rateLimitPerMinute,
    timeWindow: '1 minute' as const,
    cache: 10000,
    allowList: config.rateLimitAllowlist,
    ...(redis !== undefined ? { redis } : {}),
    errorResponseBuilder: (_request: unknown, context: { after: string }) => ({
      error: 'Rate limit exceeded',
      code: 'RATE_LIMIT_EXCEEDED',
      message: `Too many requests. Try again in ${context.after}`,
      retryAfter: context.after,
    }),
  };
}
