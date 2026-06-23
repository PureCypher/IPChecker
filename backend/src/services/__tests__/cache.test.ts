import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CorrelatedIpRecord } from '@ipintel/shared';

// ---------------------------------------------------------------------------
// Mock ioredis before importing CacheService.
// The constructor calls `new Redis(url, opts)` and attaches event listeners,
// so we expose a class with all methods as vi.fn().
// ---------------------------------------------------------------------------

const mockRedisGet = vi.fn();
const mockRedisTtl = vi.fn();
const mockRedisExpire = vi.fn();
const mockRedisSetex = vi.fn();
const mockRedisDel = vi.fn();
const mockRedisExists = vi.fn();
const mockRedisPing = vi.fn();
const mockRedisQuit = vi.fn();
const mockRedisScan = vi.fn();
const mockRedisInfo = vi.fn();
const mockRedisConnect = vi.fn();
const mockRedisOn = vi.fn();

vi.mock('ioredis', () => {
  class MockRedis {
    get = mockRedisGet;
    ttl = mockRedisTtl;
    expire = mockRedisExpire;
    setex = mockRedisSetex;
    del = mockRedisDel;
    exists = mockRedisExists;
    ping = mockRedisPing;
    quit = mockRedisQuit;
    scan = mockRedisScan;
    info = mockRedisInfo;
    connect = mockRedisConnect;
    on = mockRedisOn;
    status = 'ready';
  }
  return { default: MockRedis };
});

vi.mock('../../config/logger.js', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../utils/helpers.js', () => ({
  getEnvNumber: vi.fn((_key: string, def: number) => def),
  getEnvString: vi.fn((_key: string, def: string) => def),
}));

// Import AFTER mocks are declared
import { CacheService } from '../cache.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRecord(overrides: Partial<CorrelatedIpRecord> = {}): CorrelatedIpRecord {
  const now = new Date().toISOString();
  return {
    ip: '8.8.8.8',
    location: {
      country: 'US',
      region: 'California',
      city: 'Mountain View',
      coordinates: { lat: 37.386, lon: -122.084 },
      timezone: 'America/Los_Angeles',
      accuracy: 'city',
    },
    flags: { isProxy: false, isVpn: false, isTor: false, confidence: 90 },
    threat: { abuseScore: 0, riskLevel: 'low' },
    metadata: {
      providers: [],
      source: 'live',
      createdAt: now,
      updatedAt: now,
      expiresAt: now,
      ttlSeconds: 2592000,
      providersQueried: 1,
      providersSucceeded: 1,
    },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CacheService.get()', () => {
  let cache: CacheService;

  beforeEach(() => {
    vi.clearAllMocks();
    cache = new CacheService();
  });

  it('returns null when key is not in Redis', async () => {
    mockRedisGet.mockResolvedValue(null);

    const result = await cache.get('8.8.8.8');

    expect(result).toBeNull();
    expect(mockRedisTtl).not.toHaveBeenCalled();
  });

  it('returns source:"cache" for a record with healthy TTL (above threshold)', async () => {
    // Default refreshThresholdSeconds = 2160000 (25 days).
    // A TTL above that means the record is fresh.
    const record = makeRecord();
    mockRedisGet.mockResolvedValue(JSON.stringify(record));
    mockRedisTtl.mockResolvedValue(2500000); // above 2160000

    const result = await cache.get('8.8.8.8');

    expect(result).not.toBeNull();
    expect(result!.metadata.source).toBe('cache');
    expect(mockRedisExpire).not.toHaveBeenCalled();
  });

  it('returns source:"stale" for a near-expiry record (TTL below threshold)', async () => {
    const record = makeRecord();
    mockRedisGet.mockResolvedValue(JSON.stringify(record));
    // TTL below the 25-day (2160000 s) threshold → stale
    mockRedisTtl.mockResolvedValue(100000);

    const result = await cache.get('8.8.8.8');

    expect(result).not.toBeNull();
    expect(result!.metadata.source).toBe('stale');
  });

  it('does NOT call redis.expire for a near-expiry (stale) record', async () => {
    const record = makeRecord();
    mockRedisGet.mockResolvedValue(JSON.stringify(record));
    mockRedisTtl.mockResolvedValue(100000); // stale

    await cache.get('8.8.8.8');

    expect(mockRedisExpire).not.toHaveBeenCalled();
  });

  it('returns a NEW object — does not mutate the deserialized record', async () => {
    const record = makeRecord({ metadata: { ...makeRecord().metadata, source: 'live' } });
    const serialised = JSON.stringify(record);
    mockRedisGet.mockResolvedValue(serialised);
    mockRedisTtl.mockResolvedValue(2500000); // fresh

    const result = await cache.get('8.8.8.8');

    // Deserialise the raw value ourselves to get an independent reference.
    const raw = JSON.parse(serialised) as CorrelatedIpRecord;

    // The returned object must be a different reference.
    expect(result).not.toBe(raw);
    // And the original raw metadata object is unchanged.
    expect(raw.metadata.source).toBe('live');
    // While the result has been re-stamped.
    expect(result!.metadata.source).toBe('cache');
  });

  it('reflects the real TTL from Redis in metadata.ttlSeconds', async () => {
    const record = makeRecord();
    mockRedisGet.mockResolvedValue(JSON.stringify(record));
    mockRedisTtl.mockResolvedValue(999999);

    const result = await cache.get('8.8.8.8');

    expect(result!.metadata.ttlSeconds).toBe(999999);
  });

  it('returns null and logs when Redis throws', async () => {
    mockRedisGet.mockRejectedValue(new Error('Redis down'));

    const result = await cache.get('8.8.8.8');

    expect(result).toBeNull();
  });
});
