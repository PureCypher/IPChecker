import { describe, it, expect } from 'vitest';
import { buildGlobalRateLimitOptions } from './rate-limit.js';

const baseConfig = { rateLimitPerMinute: 60, rateLimitBurst: 600, rateLimitAllowlist: ['127.0.0.1'] } as any;

describe('buildGlobalRateLimitOptions', () => {
  it('does not configure a hard ban', () => {
    const opts = buildGlobalRateLimitOptions(baseConfig);
    expect('ban' in opts).toBe(false);
  });

  it('sets max from rateLimitPerMinute and a one-minute window', () => {
    const opts = buildGlobalRateLimitOptions(baseConfig);
    expect(opts.max).toBe(60);
    expect(opts.timeWindow).toBe('1 minute');
  });

  it('builds a 429-shaped error response (not a 403)', () => {
    const opts = buildGlobalRateLimitOptions(baseConfig);
    const body = opts.errorResponseBuilder!({} as any, { after: '30s' } as any);
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('uses allowList from config.rateLimitAllowlist', () => {
    const cfg = { ...baseConfig, rateLimitAllowlist: ['127.0.0.1', '10.0.0.1'] } as any;
    const opts = buildGlobalRateLimitOptions(cfg);
    expect(opts.allowList).toEqual(['127.0.0.1', '10.0.0.1']);
  });

  it('includes redis in options when a redis instance is provided', () => {
    const fakeRedis = { status: 'ready' } as any;
    const opts = buildGlobalRateLimitOptions(baseConfig, fakeRedis);
    expect((opts as any).redis).toBe(fakeRedis);
  });

  it('omits redis key entirely when no redis instance is provided (in-memory fallback)', () => {
    const opts = buildGlobalRateLimitOptions(baseConfig);
    expect('redis' in opts).toBe(false);
  });
});
