import 'dotenv/config';
import { getEnvNumber, getEnvString, getEnvBoolean } from '../utils/helpers.js';

const MIN_ADMIN_KEY_LENGTH = 32;

/**
 * Validate the admin API key based on the current environment.
 *
 * - Production: ADMIN_API_KEY must be set and at least 32 characters.
 *   The server will refuse to start otherwise.
 * - Development: A shorter key is allowed, but a warning is logged
 *   if the key is weak or missing.
 */
function validateAdminApiKey(nodeEnv: string): string {
  const key = process.env['ADMIN_API_KEY'];

  if (nodeEnv === 'production') {
    if (!key) {
      throw new Error(
        'ADMIN_API_KEY environment variable is required in production. ' +
          'Generate one with: openssl rand -base64 32'
      );
    }
    if (key.length < MIN_ADMIN_KEY_LENGTH) {
      throw new Error(
        `ADMIN_API_KEY must be at least ${MIN_ADMIN_KEY_LENGTH} characters in production ` +
          `(current length: ${key.length}). Generate one with: openssl rand -base64 32`
      );
    }
    return key;
  }

  // Non-production environments
  if (!key) {
    console.warn(
      '[SECURITY WARNING] ADMIN_API_KEY is not set. ' +
        'Admin endpoints will be inaccessible. ' +
        'Set ADMIN_API_KEY in your .env file (generate with: openssl rand -base64 32).'
    );
    // Return empty string - admin routes will always reject since no key can match
    return '';
  }

  if (key.length < MIN_ADMIN_KEY_LENGTH) {
    console.warn(
      `[SECURITY WARNING] ADMIN_API_KEY is only ${key.length} characters. ` +
        `A minimum of ${MIN_ADMIN_KEY_LENGTH} characters is recommended. ` +
        'Generate a strong key with: openssl rand -base64 32'
    );
  }

  return key;
}

const nodeEnv = getEnvString('NODE_ENV', 'development');

/**
 * Validate that DATABASE_URL is configured.
 *
 * - Production: DATABASE_URL must be set explicitly. The server will
 *   refuse to start without it to prevent accidental use of default
 *   credentials.
 * - Development: Falls back to a local default but logs a warning so
 *   developers are aware the variable is missing.
 */
function validateDatabaseUrl(env: string): string {
  const url = process.env['DATABASE_URL'];

  if (env === 'production') {
    if (!url) {
      throw new Error(
        'DATABASE_URL environment variable is required in production. ' +
          'Example: postgresql://postgres:<password>@db:5432/ipintel'
      );
    }
    return url;
  }

  // Non-production environments
  if (!url) {
    console.warn(
      '[SECURITY WARNING] DATABASE_URL is not set. ' +
        'Falling back to default local credentials (postgresql://postgres:postgres@localhost:5432/ipintel). ' +
        'Set DATABASE_URL in your .env file for production use.'
    );
    return 'postgresql://postgres:postgres@localhost:5432/ipintel';
  }

  return url;
}

/**
 * Validate that REDIS_URL is configured.
 *
 * - Production: REDIS_URL must be set explicitly. The server will
 *   refuse to start without it to prevent running against an
 *   unauthenticated Redis instance.
 * - Development: Falls back to a local default but logs a warning.
 */
function validateRedisUrl(env: string): string {
  const url = process.env['REDIS_URL'];

  if (env === 'production') {
    if (!url) {
      throw new Error(
        'REDIS_URL environment variable is required in production. ' +
          'Example: redis://:<password>@redis:6379'
      );
    }
    return url;
  }

  // Non-production environments
  if (!url) {
    console.warn(
      '[SECURITY WARNING] REDIS_URL is not set. ' +
        'Falling back to default local Redis (redis://localhost:6379). ' +
        'Set REDIS_URL in your .env file for production use.'
    );
    return 'redis://localhost:6379';
  }

  return url;
}

/**
 * Application configuration loaded from environment variables
 */
export const config = {
  // Server
  nodeEnv,
  port: getEnvNumber('PORT', 3000),
  host: getEnvString('HOST', '0.0.0.0'),

  // Database
  databaseUrl: validateDatabaseUrl(nodeEnv),
  redisUrl: validateRedisUrl(nodeEnv),

  // Admin
  adminApiKey: validateAdminApiKey(nodeEnv),

  // API Key Authentication
  // Default: required in production, optional in development
  requireApiKey: getEnvBoolean(
    'REQUIRE_API_KEY',
    nodeEnv === 'production'
  ),

  // Caching
  cacheTtlSeconds: getEnvNumber('CACHE_TTL_SECONDS', 2592000), // 30 days
  cacheRefreshThresholdSeconds: getEnvNumber(
    'CACHE_REFRESH_THRESHOLD_SECONDS',
    2160000
  ), // 25 days

  // Providers
  lookupGlobalTimeoutMs: getEnvNumber('LOOKUP_GLOBAL_TIMEOUT_MS', 5000),
  providerConcurrency: getEnvNumber('PROVIDER_CONCURRENCY', 16),
  providerTimeoutMs: getEnvNumber('PROVIDER_TIMEOUT_MS', 3000),
  providerRetries: getEnvNumber('PROVIDER_RETRIES', 2),
  providerRetryDelayMs: getEnvNumber('PROVIDER_RETRY_DELAY_MS', 500),

  // Rate Limiting
  rateLimitPerMinute: getEnvNumber('RATE_LIMIT_PER_MINUTE', 60),
  rateLimitBurst: getEnvNumber('RATE_LIMIT_BURST', 10),
  rateLimitBlockDuration: getEnvNumber('RATE_LIMIT_BLOCK_DURATION', 300),

  // High Load Detection
  highLoadEventLoopLagMs: getEnvNumber('HIGH_LOAD_EVENT_LOOP_LAG_MS', 50),
  highLoadP95LatencyMs: getEnvNumber('HIGH_LOAD_P95_LATENCY_MS', 800),
  highLoadRedisPoolUsagePct: getEnvNumber(
    'HIGH_LOAD_REDIS_POOL_USAGE_PCT',
    80
  ),
  highLoadPostgresConnections: getEnvNumber(
    'HIGH_LOAD_POSTGRES_CONNECTIONS',
    18
  ),
  highLoadPendingJobs: getEnvNumber('HIGH_LOAD_PENDING_JOBS', 100),

  // Circuit Breaker
  circuitBreakerFailureThreshold: getEnvNumber(
    'CIRCUIT_BREAKER_FAILURE_THRESHOLD',
    5
  ),
  circuitBreakerResetTimeoutMs: getEnvNumber(
    'CIRCUIT_BREAKER_RESET_TIMEOUT_MS',
    60000
  ),
  circuitBreakerHalfOpenAttempts: getEnvNumber(
    'CIRCUIT_BREAKER_HALF_OPEN_ATTEMPTS',
    1
  ),

  // CORS
  corsOrigin: getEnvString('CORS_ORIGIN', ''),

  // Logging
  logLevel: getEnvString('LOG_LEVEL', 'info'),
  logPretty: getEnvBoolean('LOG_PRETTY', false),

  // Observability
  sentryDsn: getEnvString('SENTRY_DSN', ''),
  sentryEnvironment: getEnvString('SENTRY_ENVIRONMENT', 'production'),

  // App metadata
  appName: getEnvString('PUBLIC_APP_NAME', 'IP Intelligence Correlator'),
  appVersion: '1.0.0',

  // Reverse DNS
  reverseDnsCacheTtlSeconds: getEnvNumber('REVERSE_DNS_CACHE_TTL_SECONDS', 14400), // 4 hours
  reverseDnsConcurrency: getEnvNumber('REVERSE_DNS_CONCURRENCY', 50),
  reverseDnsTimeoutMs: getEnvNumber('REVERSE_DNS_TIMEOUT_MS', 5000),
  reverseDnsRateLimit: getEnvNumber('REVERSE_DNS_RATE_LIMIT', 10000),
  reverseDnsMaxIps: getEnvNumber('REVERSE_DNS_MAX_IPS', 10000),
  reverseDnsStreamTimeoutMs: getEnvNumber('REVERSE_DNS_STREAM_TIMEOUT_MS', 1800000), // 30 min

  // Geofence URL Check
  geofence: {
    defaultRegions: getEnvString('GEOFENCE_DEFAULT_REGIONS', 'us,gb,de,fr,nl,jp')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[a-z]{2}$/.test(s)),
    // Tor pool: countryCode -> { host, port }. Defaults match docker-compose service names.
    torPool: {
      us: { host: getEnvString('GEOFENCE_TOR_US_HOST', 'tor-us'), port: getEnvNumber('GEOFENCE_TOR_US_PORT', 9050) },
      gb: { host: getEnvString('GEOFENCE_TOR_GB_HOST', 'tor-gb'), port: getEnvNumber('GEOFENCE_TOR_GB_PORT', 9050) },
      de: { host: getEnvString('GEOFENCE_TOR_DE_HOST', 'tor-de'), port: getEnvNumber('GEOFENCE_TOR_DE_PORT', 9050) },
      fr: { host: getEnvString('GEOFENCE_TOR_FR_HOST', 'tor-fr'), port: getEnvNumber('GEOFENCE_TOR_FR_PORT', 9050) },
      nl: { host: getEnvString('GEOFENCE_TOR_NL_HOST', 'tor-nl'), port: getEnvNumber('GEOFENCE_TOR_NL_PORT', 9050) },
      jp: { host: getEnvString('GEOFENCE_TOR_JP_HOST', 'tor-jp'), port: getEnvNumber('GEOFENCE_TOR_JP_PORT', 9050) },
    } as Record<string, { host: string; port: number }>,
    fetchTimeoutMs: getEnvNumber('GEOFENCE_FETCH_TIMEOUT_MS', 20_000),
    overallTimeoutMs: getEnvNumber('GEOFENCE_OVERALL_TIMEOUT_MS', 25_000),
    bodyMaxBytes: getEnvNumber('GEOFENCE_BODY_MAX_BYTES', 65_536),
    maxRedirectHops: getEnvNumber('GEOFENCE_MAX_REDIRECT_HOPS', 10),
    rateLimitPerMinute: getEnvNumber('GEOFENCE_RATE_LIMIT_PER_MINUTE', 10),
    healthCheckIntervalMs: getEnvNumber('GEOFENCE_HEALTH_INTERVAL_MS', 5 * 60_000),
  },
} as const;

export type Config = typeof config;
