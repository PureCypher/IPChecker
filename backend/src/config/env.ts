import 'dotenv/config';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MIN_ADMIN_KEY_LENGTH = 32;

// ---------------------------------------------------------------------------
// Raw env schema
//
// Every field is optional at the schema level so Zod can collect ALL errors
// before throwing. Production-required rules are enforced via .superRefine()
// below so the aggregated error message lists every problem at once.
// ---------------------------------------------------------------------------

const rawEnvSchema = z.object({
  NODE_ENV: z.string().optional(),

  // Server
  PORT: z.string().optional(),
  HOST: z.string().optional(),

  // Database
  DATABASE_URL: z.string().optional(),

  // Redis
  REDIS_URL: z.string().optional(),

  // Admin
  ADMIN_API_KEY: z.string().optional(),

  // API Key Authentication
  REQUIRE_API_KEY: z.string().optional(),

  // Caching
  CACHE_TTL_SECONDS: z.string().optional(),
  CACHE_REFRESH_THRESHOLD_SECONDS: z.string().optional(),

  // Providers
  LOOKUP_GLOBAL_TIMEOUT_MS: z.string().optional(),
  PROVIDER_CONCURRENCY: z.string().optional(),
  PROVIDER_TIMEOUT_MS: z.string().optional(),
  PROVIDER_RETRIES: z.string().optional(),
  PROVIDER_RETRY_DELAY_MS: z.string().optional(),

  // Rate Limiting
  RATE_LIMIT_PER_MINUTE: z.string().optional(),
  RATE_LIMIT_BURST: z.string().optional(),
  RATE_LIMIT_BLOCK_DURATION: z.string().optional(),
  RATE_LIMIT_ALLOWLIST: z.string().optional(),
  RATE_LIMIT_REDIS_ENABLED: z.string().optional(),

  // High Load Detection
  HIGH_LOAD_EVENT_LOOP_LAG_MS: z.string().optional(),
  HIGH_LOAD_P95_LATENCY_MS: z.string().optional(),
  HIGH_LOAD_REDIS_POOL_USAGE_PCT: z.string().optional(),
  HIGH_LOAD_POSTGRES_CONNECTIONS: z.string().optional(),
  HIGH_LOAD_PENDING_JOBS: z.string().optional(),

  // Circuit Breaker
  CIRCUIT_BREAKER_FAILURE_THRESHOLD: z.string().optional(),
  CIRCUIT_BREAKER_RESET_TIMEOUT_MS: z.string().optional(),
  CIRCUIT_BREAKER_HALF_OPEN_ATTEMPTS: z.string().optional(),

  // CORS
  CORS_ORIGIN: z.string().optional(),
  CORS_ALLOWED_METHODS: z.string().optional(),
  CORS_ALLOWED_HEADERS: z.string().optional(),

  // Logging
  LOG_LEVEL: z.string().optional(),
  LOG_PRETTY: z.string().optional(),

  // Observability
  SENTRY_DSN: z.string().optional(),
  SENTRY_ENVIRONMENT: z.string().optional(),

  // App metadata
  PUBLIC_APP_NAME: z.string().optional(),

  // Reverse DNS
  REVERSE_DNS_CACHE_TTL_SECONDS: z.string().optional(),
  REVERSE_DNS_CONCURRENCY: z.string().optional(),
  REVERSE_DNS_TIMEOUT_MS: z.string().optional(),
  REVERSE_DNS_RATE_LIMIT: z.string().optional(),
  REVERSE_DNS_MAX_IPS: z.string().optional(),
  REVERSE_DNS_STREAM_TIMEOUT_MS: z.string().optional(),

  // Geofence
  GEOFENCE_DEFAULT_REGIONS: z.string().optional(),
  GEOFENCE_TOR_US_HOST: z.string().optional(),
  GEOFENCE_TOR_US_PORT: z.string().optional(),
  GEOFENCE_TOR_GB_HOST: z.string().optional(),
  GEOFENCE_TOR_GB_PORT: z.string().optional(),
  GEOFENCE_TOR_DE_HOST: z.string().optional(),
  GEOFENCE_TOR_DE_PORT: z.string().optional(),
  GEOFENCE_TOR_FR_HOST: z.string().optional(),
  GEOFENCE_TOR_FR_PORT: z.string().optional(),
  GEOFENCE_TOR_NL_HOST: z.string().optional(),
  GEOFENCE_TOR_NL_PORT: z.string().optional(),
  GEOFENCE_TOR_JP_HOST: z.string().optional(),
  GEOFENCE_TOR_JP_PORT: z.string().optional(),
  GEOFENCE_FETCH_TIMEOUT_MS: z.string().optional(),
  GEOFENCE_OVERALL_TIMEOUT_MS: z.string().optional(),
  GEOFENCE_BODY_MAX_BYTES: z.string().optional(),
  GEOFENCE_MAX_REDIRECT_HOPS: z.string().optional(),
  GEOFENCE_RATE_LIMIT_PER_MINUTE: z.string().optional(),
  GEOFENCE_HEALTH_INTERVAL_MS: z.string().optional(),

  // Proxycheck (#4)
  PROXYCHECK_BASE_URL: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function envNum(raw: string | undefined, defaultValue: number): number {
  if (!raw) return defaultValue;
  const parsed = parseInt(raw, 10);
  return isNaN(parsed) ? defaultValue : parsed;
}

function envBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (!raw) return defaultValue;
  return raw.toLowerCase() === 'true' || raw === '1';
}

function envStr(raw: string | undefined, defaultValue: string): string {
  return raw || defaultValue;
}

/**
 * Parse a comma-separated env var into a trimmed string array.
 * Empty string produces a single-item array of the defaultValue string,
 * so callers always receive the default items.
 */
function envList(raw: string | undefined, defaultValue: string): string[] {
  const source = raw !== undefined ? raw : defaultValue;
  return source
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// ---------------------------------------------------------------------------
// buildConfig — pure function; accepts an env-variable record.
// The module-level `config` constant calls this with process.env.
// Exporting it enables lightweight unit tests without dynamic import.
// ---------------------------------------------------------------------------

export function buildConfig(env: Record<string, string | undefined>) {
  // Parse the raw env, catching all field-level errors at once.
  const parseResult = rawEnvSchema.safeParse(env);
  if (!parseResult.success) {
    const lines = parseResult.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuration errors:\n${lines.join('\n')}`);
  }

  const raw = parseResult.data;
  const nodeEnv = envStr(raw.NODE_ENV, 'development');
  const isProd = nodeEnv === 'production';

  // Collect ALL cross-field / prod-required validation problems.
  const problems: string[] = [];

  // ── DATABASE_URL ──────────────────────────────────────────────────────────
  let databaseUrl: string;
  if (isProd) {
    if (!raw.DATABASE_URL) {
      problems.push(
        'DATABASE_URL is required in production. ' +
          'Example: postgresql://postgres:<password>@db:5432/ipintel'
      );
      databaseUrl = ''; // placeholder; we will throw below
    } else {
      databaseUrl = raw.DATABASE_URL;
    }
  } else {
    if (!raw.DATABASE_URL) {
      console.warn(
        '[SECURITY WARNING] DATABASE_URL is not set. ' +
          'Falling back to default local credentials (postgresql://postgres:postgres@localhost:5432/ipintel). ' +
          'Set DATABASE_URL in your .env file for production use.'
      );
    }
    databaseUrl = raw.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/ipintel';
  }

  // ── REDIS_URL ─────────────────────────────────────────────────────────────
  let redisUrl: string;
  if (isProd) {
    if (!raw.REDIS_URL) {
      problems.push(
        'REDIS_URL is required in production. ' +
          'Example: redis://:<password>@redis:6379'
      );
      redisUrl = '';
    } else {
      redisUrl = raw.REDIS_URL;
    }
  } else {
    if (!raw.REDIS_URL) {
      console.warn(
        '[SECURITY WARNING] REDIS_URL is not set. ' +
          'Falling back to default local Redis (redis://localhost:6379). ' +
          'Set REDIS_URL in your .env file for production use.'
      );
    }
    redisUrl = raw.REDIS_URL ?? 'redis://localhost:6379';
  }

  // ── ADMIN_API_KEY ─────────────────────────────────────────────────────────
  let adminApiKey: string;
  if (isProd) {
    if (!raw.ADMIN_API_KEY) {
      problems.push(
        'ADMIN_API_KEY is required in production. ' +
          'Generate one with: openssl rand -base64 32'
      );
      adminApiKey = '';
    } else if (raw.ADMIN_API_KEY.length < MIN_ADMIN_KEY_LENGTH) {
      problems.push(
        `ADMIN_API_KEY must be at least ${MIN_ADMIN_KEY_LENGTH} characters in production ` +
          `(current length: ${raw.ADMIN_API_KEY.length}). Generate one with: openssl rand -base64 32`
      );
      adminApiKey = raw.ADMIN_API_KEY;
    } else {
      adminApiKey = raw.ADMIN_API_KEY;
    }
  } else {
    if (!raw.ADMIN_API_KEY) {
      console.warn(
        '[SECURITY WARNING] ADMIN_API_KEY is not set. ' +
          'Admin endpoints will be inaccessible. ' +
          'Set ADMIN_API_KEY in your .env file (generate with: openssl rand -base64 32).'
      );
      adminApiKey = '';
    } else {
      if (raw.ADMIN_API_KEY.length < MIN_ADMIN_KEY_LENGTH) {
        console.warn(
          `[SECURITY WARNING] ADMIN_API_KEY is only ${raw.ADMIN_API_KEY.length} characters. ` +
            `A minimum of ${MIN_ADMIN_KEY_LENGTH} characters is recommended. ` +
            'Generate a strong key with: openssl rand -base64 32'
        );
      }
      adminApiKey = raw.ADMIN_API_KEY;
    }
  }

  // Throw ONE aggregated error if any prod-required rules failed.
  if (problems.length > 0) {
    throw new Error(
      `Configuration errors (${problems.length} problem${problems.length > 1 ? 's' : ''}):\n` +
        problems.map((p) => `  - ${p}`).join('\n')
    );
  }

  // ── rateLimitRedisEnabled default: true when REDIS_URL is set ─────────────
  const rateLimitRedisEnabledDefault = raw.REDIS_URL !== undefined && raw.REDIS_URL.length > 0;
  const rateLimitRedisEnabled = raw.RATE_LIMIT_REDIS_ENABLED !== undefined
    ? envBool(raw.RATE_LIMIT_REDIS_ENABLED, rateLimitRedisEnabledDefault)
    : rateLimitRedisEnabledDefault;

  return {
    // Server
    nodeEnv,
    port: envNum(raw.PORT, 3000),
    host: envStr(raw.HOST, '0.0.0.0'),

    // Database
    databaseUrl,
    redisUrl,

    // Admin
    adminApiKey,

    // API Key Authentication
    requireApiKey: envBool(raw.REQUIRE_API_KEY, isProd),

    // Caching
    cacheTtlSeconds: envNum(raw.CACHE_TTL_SECONDS, 2592000), // 30 days
    cacheRefreshThresholdSeconds: envNum(raw.CACHE_REFRESH_THRESHOLD_SECONDS, 2160000), // 25 days

    // Providers
    lookupGlobalTimeoutMs: envNum(raw.LOOKUP_GLOBAL_TIMEOUT_MS, 5000),
    providerConcurrency: envNum(raw.PROVIDER_CONCURRENCY, 16),
    providerTimeoutMs: envNum(raw.PROVIDER_TIMEOUT_MS, 3000),
    providerRetries: envNum(raw.PROVIDER_RETRIES, 2),
    providerRetryDelayMs: envNum(raw.PROVIDER_RETRY_DELAY_MS, 500),

    // Rate Limiting
    rateLimitPerMinute: envNum(raw.RATE_LIMIT_PER_MINUTE, 60),
    rateLimitBurst: envNum(raw.RATE_LIMIT_BURST, 10),
    rateLimitBlockDuration: envNum(raw.RATE_LIMIT_BLOCK_DURATION, 300),
    rateLimitAllowlist: envList(raw.RATE_LIMIT_ALLOWLIST, '127.0.0.1'), // #45
    rateLimitRedisEnabled, // #43/#47

    // High Load Detection
    highLoadEventLoopLagMs: envNum(raw.HIGH_LOAD_EVENT_LOOP_LAG_MS, 50),
    highLoadP95LatencyMs: envNum(raw.HIGH_LOAD_P95_LATENCY_MS, 800),
    highLoadRedisPoolUsagePct: envNum(raw.HIGH_LOAD_REDIS_POOL_USAGE_PCT, 80),
    highLoadPostgresConnections: envNum(raw.HIGH_LOAD_POSTGRES_CONNECTIONS, 18),
    highLoadPendingJobs: envNum(raw.HIGH_LOAD_PENDING_JOBS, 100),

    // Circuit Breaker
    circuitBreakerFailureThreshold: envNum(raw.CIRCUIT_BREAKER_FAILURE_THRESHOLD, 5),
    circuitBreakerResetTimeoutMs: envNum(raw.CIRCUIT_BREAKER_RESET_TIMEOUT_MS, 60000),
    circuitBreakerHalfOpenAttempts: envNum(raw.CIRCUIT_BREAKER_HALF_OPEN_ATTEMPTS, 1),

    // CORS
    corsOrigin: envStr(raw.CORS_ORIGIN, ''),
    corsAllowedMethods: envList(raw.CORS_ALLOWED_METHODS, 'GET,POST,OPTIONS'), // #42/#48
    corsAllowedHeaders: envList( // #42/#48
      raw.CORS_ALLOWED_HEADERS,
      'Content-Type,X-API-Key,X-Admin-Key'
    ),

    // Logging
    logLevel: envStr(raw.LOG_LEVEL, 'info'),
    logPretty: envBool(raw.LOG_PRETTY, false),

    // Observability
    sentryDsn: envStr(raw.SENTRY_DSN, ''),
    sentryEnvironment: envStr(raw.SENTRY_ENVIRONMENT, 'production'),

    // App metadata
    appName: envStr(raw.PUBLIC_APP_NAME, 'IP Intelligence Correlator'),
    appVersion: '1.0.0',

    // Reverse DNS
    reverseDnsCacheTtlSeconds: envNum(raw.REVERSE_DNS_CACHE_TTL_SECONDS, 14400), // 4 hours
    reverseDnsConcurrency: envNum(raw.REVERSE_DNS_CONCURRENCY, 50),
    reverseDnsTimeoutMs: envNum(raw.REVERSE_DNS_TIMEOUT_MS, 5000),
    reverseDnsRateLimit: envNum(raw.REVERSE_DNS_RATE_LIMIT, 10000),
    reverseDnsMaxIps: envNum(raw.REVERSE_DNS_MAX_IPS, 10000),
    reverseDnsStreamTimeoutMs: envNum(raw.REVERSE_DNS_STREAM_TIMEOUT_MS, 1800000), // 30 min

    // Geofence URL Check
    geofence: {
      defaultRegions: envStr(raw.GEOFENCE_DEFAULT_REGIONS, 'us,gb,de,fr,nl,jp')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[a-z]{2}$/.test(s)),
      torPool: {
        us: { host: envStr(raw.GEOFENCE_TOR_US_HOST, 'tor-us'), port: envNum(raw.GEOFENCE_TOR_US_PORT, 9050) },
        gb: { host: envStr(raw.GEOFENCE_TOR_GB_HOST, 'tor-gb'), port: envNum(raw.GEOFENCE_TOR_GB_PORT, 9050) },
        de: { host: envStr(raw.GEOFENCE_TOR_DE_HOST, 'tor-de'), port: envNum(raw.GEOFENCE_TOR_DE_PORT, 9050) },
        fr: { host: envStr(raw.GEOFENCE_TOR_FR_HOST, 'tor-fr'), port: envNum(raw.GEOFENCE_TOR_FR_PORT, 9050) },
        nl: { host: envStr(raw.GEOFENCE_TOR_NL_HOST, 'tor-nl'), port: envNum(raw.GEOFENCE_TOR_NL_PORT, 9050) },
        jp: { host: envStr(raw.GEOFENCE_TOR_JP_HOST, 'tor-jp'), port: envNum(raw.GEOFENCE_TOR_JP_PORT, 9050) },
      } as Record<string, { host: string; port: number }>,
      fetchTimeoutMs: envNum(raw.GEOFENCE_FETCH_TIMEOUT_MS, 20_000),
      overallTimeoutMs: envNum(raw.GEOFENCE_OVERALL_TIMEOUT_MS, 25_000),
      bodyMaxBytes: envNum(raw.GEOFENCE_BODY_MAX_BYTES, 65_536),
      maxRedirectHops: envNum(raw.GEOFENCE_MAX_REDIRECT_HOPS, 10),
      rateLimitPerMinute: envNum(raw.GEOFENCE_RATE_LIMIT_PER_MINUTE, 10),
      healthCheckIntervalMs: envNum(raw.GEOFENCE_HEALTH_INTERVAL_MS, 5 * 60_000),
    },

    // Proxycheck (#4)
    proxycheckBaseUrl: envStr(raw.PROXYCHECK_BASE_URL, 'https://proxycheck.io/v2'),
  } as const;
}

/**
 * Application configuration loaded from environment variables.
 * Parsed once at module load; throws an aggregated error listing every
 * problem if the environment is invalid.
 */
export const config = buildConfig(process.env as Record<string, string | undefined>);

export type Config = typeof config;
