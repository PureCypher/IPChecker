import { describe, it, expect } from 'vitest';
import { buildConfig } from './env.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal valid development env (no DATABASE_URL / REDIS_URL / ADMIN_API_KEY
 *  required in non-production). Warnings are emitted to stderr — suppressed in
 *  tests via Vitest's captured output. */
const devBase: Record<string, string> = {
  NODE_ENV: 'development',
};

/** Minimal valid production env with all prod-required fields present. */
const prodBase: Record<string, string> = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://postgres:secret@db:5432/ipintel',
  REDIS_URL: 'redis://:secret@redis:6379',
  ADMIN_API_KEY: 'a'.repeat(32),
};

// ---------------------------------------------------------------------------
// Default values (spot-check representative fields)
// ---------------------------------------------------------------------------

describe('buildConfig – defaults', () => {
  it('returns expected server defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.port).toBe(3000);
    expect(cfg.host).toBe('0.0.0.0');
    expect(cfg.nodeEnv).toBe('development');
  });

  it('returns expected cache defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.cacheTtlSeconds).toBe(2592000);
    expect(cfg.cacheRefreshThresholdSeconds).toBe(2160000);
  });

  it('returns expected provider defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.providerConcurrency).toBe(16);
    expect(cfg.providerTimeoutMs).toBe(3000);
    expect(cfg.providerRetries).toBe(2);
  });

  it('returns expected rate-limit defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.rateLimitPerMinute).toBe(60);
    expect(cfg.rateLimitBurst).toBe(10);
    expect(cfg.rateLimitBlockDuration).toBe(300);
  });

  it('returns expected CORS defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.corsOrigin).toBe('');
  });

  it('returns expected logging defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.logLevel).toBe('info');
    expect(cfg.logPretty).toBe(false);
  });

  it('returns expected geofence defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.geofence.defaultRegions).toEqual(['us', 'gb', 'de', 'fr', 'nl', 'jp']);
    expect(cfg.geofence.fetchTimeoutMs).toBe(20_000);
    expect(cfg.geofence.torPool['us']).toEqual({ host: 'tor-us', port: 9050 });
  });

  it('returns expected app defaults', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.appVersion).toBe('1.0.0');
    expect(cfg.appName).toBe('IP Intelligence Correlator');
  });

  it('does NOT require API key in development by default', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.requireApiKey).toBe(false);
  });

  it('requires API key in production by default', () => {
    const cfg = buildConfig(prodBase);
    expect(cfg.requireApiKey).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// New fields — P5 additions
// ---------------------------------------------------------------------------

describe('buildConfig – proxycheckBaseUrl (#4)', () => {
  it('defaults to the canonical proxycheck.io URL', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.proxycheckBaseUrl).toBe('https://proxycheck.io/v2');
  });

  it('overrides the URL via PROXYCHECK_BASE_URL', () => {
    const cfg = buildConfig({ ...devBase, PROXYCHECK_BASE_URL: 'http://localhost:9999' });
    expect(cfg.proxycheckBaseUrl).toBe('http://localhost:9999');
  });
});

describe('buildConfig – rateLimitAllowlist (#45)', () => {
  it('defaults to ["127.0.0.1"]', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.rateLimitAllowlist).toEqual(['127.0.0.1']);
  });

  it('parses a comma-separated list and trims whitespace', () => {
    const cfg = buildConfig({
      ...devBase,
      RATE_LIMIT_ALLOWLIST: '127.0.0.1, 10.0.0.1 , ::1',
    });
    expect(cfg.rateLimitAllowlist).toEqual(['127.0.0.1', '10.0.0.1', '::1']);
  });

  it('filters out empty entries from the list', () => {
    const cfg = buildConfig({
      ...devBase,
      RATE_LIMIT_ALLOWLIST: '127.0.0.1,,10.0.0.2',
    });
    expect(cfg.rateLimitAllowlist).toEqual(['127.0.0.1', '10.0.0.2']);
  });
});

describe('buildConfig – rateLimitRedisEnabled (#43/#47)', () => {
  it('defaults to false when REDIS_URL is absent', () => {
    const cfg = buildConfig({ NODE_ENV: 'development' });
    expect(cfg.rateLimitRedisEnabled).toBe(false);
  });

  it('defaults to true when REDIS_URL is present', () => {
    const cfg = buildConfig({ ...devBase, REDIS_URL: 'redis://localhost:6379' });
    expect(cfg.rateLimitRedisEnabled).toBe(true);
  });

  it('can be explicitly disabled even when REDIS_URL is set', () => {
    const cfg = buildConfig({
      ...devBase,
      REDIS_URL: 'redis://localhost:6379',
      RATE_LIMIT_REDIS_ENABLED: 'false',
    });
    expect(cfg.rateLimitRedisEnabled).toBe(false);
  });

  it('can be explicitly enabled (overrides absence of REDIS_URL)', () => {
    const cfg = buildConfig({ NODE_ENV: 'development', RATE_LIMIT_REDIS_ENABLED: 'true' });
    expect(cfg.rateLimitRedisEnabled).toBe(true);
  });
});

describe('buildConfig – corsAllowedMethods + corsAllowedHeaders (#42/#48)', () => {
  it('defaults corsAllowedMethods to ["GET", "POST", "OPTIONS"]', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.corsAllowedMethods).toEqual(['GET', 'POST', 'OPTIONS']);
  });

  it('defaults corsAllowedHeaders to the three standard headers', () => {
    const cfg = buildConfig(devBase);
    expect(cfg.corsAllowedHeaders).toEqual(['Content-Type', 'X-API-Key', 'X-Admin-Key']);
  });

  it('parses CORS_ALLOWED_METHODS from env and trims whitespace', () => {
    const cfg = buildConfig({
      ...devBase,
      CORS_ALLOWED_METHODS: 'GET, POST, PUT, DELETE',
    });
    expect(cfg.corsAllowedMethods).toEqual(['GET', 'POST', 'PUT', 'DELETE']);
  });

  it('parses CORS_ALLOWED_HEADERS from env and trims whitespace', () => {
    const cfg = buildConfig({
      ...devBase,
      CORS_ALLOWED_HEADERS: 'Content-Type , Authorization , X-Custom',
    });
    expect(cfg.corsAllowedHeaders).toEqual(['Content-Type', 'Authorization', 'X-Custom']);
  });
});

// ---------------------------------------------------------------------------
// Production-required rules — must still throw
// ---------------------------------------------------------------------------

describe('buildConfig – production required rules', () => {
  it('throws when NODE_ENV=production and ADMIN_API_KEY is absent', () => {
    expect(() =>
      buildConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:secret@db:5432/ipintel',
        REDIS_URL: 'redis://:secret@redis:6379',
        // ADMIN_API_KEY intentionally absent
      })
    ).toThrow(/ADMIN_API_KEY/);
  });

  it('throws when NODE_ENV=production and ADMIN_API_KEY is shorter than 32 chars', () => {
    expect(() =>
      buildConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:secret@db:5432/ipintel',
        REDIS_URL: 'redis://:secret@redis:6379',
        ADMIN_API_KEY: 'too-short',
      })
    ).toThrow(/ADMIN_API_KEY/);
  });

  it('throws when NODE_ENV=production and DATABASE_URL is absent', () => {
    expect(() =>
      buildConfig({
        NODE_ENV: 'production',
        REDIS_URL: 'redis://:secret@redis:6379',
        ADMIN_API_KEY: 'a'.repeat(32),
        // DATABASE_URL intentionally absent
      })
    ).toThrow(/DATABASE_URL/);
  });

  it('throws when NODE_ENV=production and REDIS_URL is absent', () => {
    expect(() =>
      buildConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:secret@db:5432/ipintel',
        ADMIN_API_KEY: 'a'.repeat(32),
        // REDIS_URL intentionally absent
      })
    ).toThrow(/REDIS_URL/);
  });

  it('aggregates multiple prod errors into a single throw', () => {
    let message = '';
    try {
      buildConfig({ NODE_ENV: 'production' }); // missing DATABASE_URL, REDIS_URL, ADMIN_API_KEY
    } catch (err) {
      message = (err as Error).message;
    }
    // All three problems should appear in the same error message.
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).toMatch(/REDIS_URL/);
    expect(message).toMatch(/ADMIN_API_KEY/);
  });

  it('accepts a valid production env without throwing', () => {
    expect(() => buildConfig(prodBase)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Numeric / boolean overrides
// ---------------------------------------------------------------------------

describe('buildConfig – numeric and boolean overrides', () => {
  it('overrides PORT from env', () => {
    const cfg = buildConfig({ ...devBase, PORT: '8080' });
    expect(cfg.port).toBe(8080);
  });

  it('overrides PROVIDER_CONCURRENCY from env', () => {
    const cfg = buildConfig({ ...devBase, PROVIDER_CONCURRENCY: '8' });
    expect(cfg.providerConcurrency).toBe(8);
  });

  it('overrides LOG_PRETTY from env', () => {
    const cfg = buildConfig({ ...devBase, LOG_PRETTY: 'true' });
    expect(cfg.logPretty).toBe(true);
  });

  it('uses default for non-numeric PORT', () => {
    const cfg = buildConfig({ ...devBase, PORT: 'not-a-number' });
    expect(cfg.port).toBe(3000);
  });
});
