import type { Config } from './env.js';

/**
 * Global rate-limit plugin options.
 * No `ban`: exceeding the window returns a recoverable 429, never a hard 403.
 * (P5 will add a shared Redis store for cluster-wide consistency.)
 */
export function buildGlobalRateLimitOptions(config: Config) {
  return {
    global: true,
    max: config.rateLimitPerMinute,
    timeWindow: '1 minute',
    cache: 10000,
    allowList: ['127.0.0.1'],
    errorResponseBuilder: (_request: unknown, context: { after: string }) => ({
      error: 'Rate limit exceeded',
      code: 'RATE_LIMIT_EXCEEDED',
      message: `Too many requests. Try again in ${context.after}`,
      retryAfter: context.after,
    }),
  };
}
