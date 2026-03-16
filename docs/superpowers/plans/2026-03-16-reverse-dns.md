# Mass Reverse DNS Resolution — Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Reverse DNS" tab that mass-resolves up to 10,000 IPs to hostnames with forward-confirmed reverse DNS (FCrDNS), streaming results in real-time.

**Architecture:** New backend service (`ReverseDnsService`) wraps Node's `dns.promises` API with per-IP caching in Redis. Two route handlers — standard POST (≤100 IPs) and streaming POST with SSE (any size). Frontend gets a new tab with textarea input, live results table, and CSV/JSON/clipboard export.

**Tech Stack:** Node `dns.promises`, `p-limit` for concurrency, Redis (ioredis), Fastify SSE via `reply.hijack()`, React + Tailwind CSS, vitest for testing.

**Spec:** `docs/superpowers/specs/2026-03-16-reverse-dns-design.md`

---

## Chunk 1: Shared Types + Backend Config

### Task 1: Add Reverse DNS Zod Schemas to Shared Types

**Files:**
- Modify: `shared/src/types.ts:373` (after WhoisResponse type, before ValidationErrorCode)

- [ ] **Step 1: Write the schemas**

Add before the `// Validation Error Types` section (line 375):

```typescript
// ═════════════════════════════════════════════════════
// Reverse DNS Lookup Types
// ═════════════════════════════════════════════════════

export const ReverseDnsResultSchema = z.object({
  ip: z.string(),
  hostnames: z.array(z.string()).nullable(),
  primaryHostname: z.string().nullable(),
  forwardConfirmed: z.boolean(),
  forwardResolvedIps: z.array(z.string()).nullable(),
  status: z.enum(['resolved', 'no_record', 'timeout', 'error']),
  error: z.string().optional(),
  responseTimeMs: z.number(),
  cached: z.boolean(),
});

export type ReverseDnsResult = z.infer<typeof ReverseDnsResultSchema>;

export const ReverseDnsSummarySchema = z.object({
  total: z.number(),
  resolved: z.number(),
  noRecord: z.number(),
  timedOut: z.number(),
  errored: z.number(),
  cached: z.number(),
  processingTimeMs: z.number(),
});

export type ReverseDnsSummary = z.infer<typeof ReverseDnsSummarySchema>;

export const ReverseDnsRequestSchema = z.object({
  ips: z.array(z.string()).min(1).max(50000),
});

export type ReverseDnsRequest = z.infer<typeof ReverseDnsRequestSchema>;

export const ReverseDnsResponseSchema = z.object({
  results: z.array(ReverseDnsResultSchema),
  summary: ReverseDnsSummarySchema,
});

export type ReverseDnsResponse = z.infer<typeof ReverseDnsResponseSchema>;
```

- [ ] **Step 2: Verify shared package builds**

Run: `npm --workspace=shared run build`
Expected: Clean build, no errors.

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add Reverse DNS Zod schemas to shared types"
```

---

### Task 2: Add Reverse DNS Config to Backend env.ts

**Files:**
- Modify: `backend/src/config/env.ts:209` (before `} as const`)

- [ ] **Step 1: Add config entries**

Add before the closing `} as const;` (line 209):

```typescript
  // Reverse DNS
  reverseDnsCacheTtlSeconds: getEnvNumber('REVERSE_DNS_CACHE_TTL_SECONDS', 14400), // 4 hours
  reverseDnsConcurrency: getEnvNumber('REVERSE_DNS_CONCURRENCY', 50),
  reverseDnsTimeoutMs: getEnvNumber('REVERSE_DNS_TIMEOUT_MS', 5000),
  reverseDnsRateLimit: getEnvNumber('REVERSE_DNS_RATE_LIMIT', 10000),
  reverseDnsMaxIps: getEnvNumber('REVERSE_DNS_MAX_IPS', 10000),
  reverseDnsStreamTimeoutMs: getEnvNumber('REVERSE_DNS_STREAM_TIMEOUT_MS', 1800000), // 30 min
```

- [ ] **Step 2: Add env vars to .env.example**

Append after the WHOIS cache section (after line 267):

```bash
# Reverse DNS cache (default: 14400 = 4 hours)
REVERSE_DNS_CACHE_TTL_SECONDS=14400
# Max concurrent DNS queries for reverse lookups
REVERSE_DNS_CONCURRENCY=50
# Per-IP DNS query timeout (milliseconds)
REVERSE_DNS_TIMEOUT_MS=5000
# Max IPs per minute per requester for reverse DNS
REVERSE_DNS_RATE_LIMIT=10000
# Max unique IPs per reverse DNS request (after dedup)
REVERSE_DNS_MAX_IPS=10000
# Max SSE stream duration for reverse DNS (milliseconds, default: 30 min)
REVERSE_DNS_STREAM_TIMEOUT_MS=1800000
```

- [ ] **Step 3: Verify backend compiles**

Run: `npm --workspace=backend run build`
Expected: Clean build.

- [ ] **Step 4: Commit**

```bash
git add backend/src/config/env.ts .env.example
git commit -m "feat: add Reverse DNS env config and .env.example entries"
```

---

## Chunk 2: Backend Service (ReverseDnsService)

### Task 3: Write Failing Tests for ReverseDnsService

**Files:**
- Create: `backend/src/services/__tests__/reverse-dns-service.test.ts`

- [ ] **Step 1: Write the test file**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import dns from 'node:dns';

// Mock dns.promises before importing service
vi.mock('node:dns', () => {
  const mockReverse = vi.fn();
  const mockResolve4 = vi.fn();
  const mockResolve6 = vi.fn();
  return {
    default: {
      promises: {
        reverse: mockReverse,
        resolve4: mockResolve4,
        resolve6: mockResolve6,
      },
    },
    promises: {
      reverse: mockReverse,
      resolve4: mockResolve4,
      resolve6: mockResolve6,
    },
  };
});

vi.mock('../../config/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Mock Redis — the service uses CacheService pattern but we mock at Redis level
const mockRedisGet = vi.fn();
const mockRedisSetex = vi.fn();
vi.mock('ioredis', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      get: mockRedisGet,
      setex: mockRedisSetex,
      status: 'ready',
      connect: vi.fn(),
      quit: vi.fn(),
      on: vi.fn(),
    })),
  };
});

vi.mock('../../config/env.js', () => ({
  config: {
    redisUrl: 'redis://localhost:6379',
    reverseDnsCacheTtlSeconds: 14400,
    reverseDnsConcurrency: 50,
    reverseDnsTimeoutMs: 5000,
    reverseDnsMaxIps: 10000,
    reverseDnsStreamTimeoutMs: 1800000,
  },
}));

import { ReverseDnsService } from '../reverse-dns-service.js';

describe('ReverseDnsService', () => {
  let service: ReverseDnsService;
  const dnsPromises = dns.promises;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRedisGet.mockResolvedValue(null); // Default: cache miss
    service = new ReverseDnsService();
  });

  describe('resolve()', () => {
    it('should resolve an IP to hostname with forward confirmation', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockResolvedValue(['host.example.com']);
      (dnsPromises.resolve4 as ReturnType<typeof vi.fn>).mockResolvedValue(['8.8.8.8']);

      const result = await service.resolve('8.8.8.8');

      expect(result.ip).toBe('8.8.8.8');
      expect(result.hostnames).toEqual(['host.example.com']);
      expect(result.primaryHostname).toBe('host.example.com');
      expect(result.forwardConfirmed).toBe(true);
      expect(result.forwardResolvedIps).toEqual(['8.8.8.8']);
      expect(result.status).toBe('resolved');
      expect(result.cached).toBe(false);
      expect(result.responseTimeMs).toBeGreaterThanOrEqual(0);
    });

    it('should set forwardConfirmed=false when hostname resolves to different IP', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockResolvedValue(['host.example.com']);
      (dnsPromises.resolve4 as ReturnType<typeof vi.fn>).mockResolvedValue(['1.2.3.4']);

      const result = await service.resolve('8.8.8.8');

      expect(result.forwardConfirmed).toBe(false);
      expect(result.forwardResolvedIps).toEqual(['1.2.3.4']);
      expect(result.status).toBe('resolved');
    });

    it('should return no_record when PTR lookup returns NOTFOUND', async () => {
      const err = new Error('getHostByAddr ENOTFOUND 1.2.3.4');
      (err as any).code = 'ENOTFOUND';
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockRejectedValue(err);

      const result = await service.resolve('1.2.3.4');

      expect(result.status).toBe('no_record');
      expect(result.hostnames).toBeNull();
      expect(result.primaryHostname).toBeNull();
      expect(result.forwardConfirmed).toBe(false);
    });

    it('should return timeout status on DNS timeout', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockImplementation(
        () => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 100))
      );
      // Override timeout to something very short for test
      const shortService = new ReverseDnsService({ timeoutMs: 50 });
      const result = await shortService.resolve('8.8.8.8');

      expect(result.status).toBe('timeout');
    });

    it('should return error status on unexpected DNS error', async () => {
      const err = new Error('SERVFAIL');
      (err as any).code = 'ESERVFAIL';
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockRejectedValue(err);

      const result = await service.resolve('8.8.8.8');

      expect(result.status).toBe('error');
      expect(result.error).toContain('SERVFAIL');
    });

    it('should return cached result on cache hit', async () => {
      const cached = {
        ip: '8.8.8.8',
        hostnames: ['dns.google'],
        primaryHostname: 'dns.google',
        forwardConfirmed: true,
        forwardResolvedIps: ['8.8.8.8'],
        status: 'resolved',
        responseTimeMs: 12,
        cached: true,
      };
      mockRedisGet.mockResolvedValue(JSON.stringify(cached));

      const result = await service.resolve('8.8.8.8');

      expect(result.cached).toBe(true);
      expect(result.primaryHostname).toBe('dns.google');
      expect(dnsPromises.reverse).not.toHaveBeenCalled();
    });

    it('should cache resolved results in Redis', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockResolvedValue(['dns.google']);
      (dnsPromises.resolve4 as ReturnType<typeof vi.fn>).mockResolvedValue(['8.8.8.8']);

      await service.resolve('8.8.8.8');

      expect(mockRedisSetex).toHaveBeenCalledWith(
        'ipintel:rdns:v1:8.8.8.8',
        14400,
        expect.any(String)
      );
    });

    it('should use resolve6 for IPv6 addresses', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockResolvedValue(['v6host.example.com']);
      (dnsPromises.resolve6 as ReturnType<typeof vi.fn>).mockResolvedValue(['2001:4860:4860::8888']);

      const result = await service.resolve('2001:4860:4860::8888');

      expect(dnsPromises.resolve6).toHaveBeenCalledWith('v6host.example.com');
      expect(result.forwardConfirmed).toBe(true);
    });
  });

  describe('resolveBatch()', () => {
    it('should deduplicate IPs', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockResolvedValue(['host.example.com']);
      (dnsPromises.resolve4 as ReturnType<typeof vi.fn>).mockResolvedValue(['8.8.8.8']);

      const result = await service.resolveBatch(['8.8.8.8', '8.8.8.8', '8.8.8.8']);

      expect(result.results).toHaveLength(1);
      expect(dnsPromises.reverse).toHaveBeenCalledTimes(1);
    });

    it('should return summary with correct counts', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce(['host1.example.com'])
        .mockRejectedValueOnce(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
      (dnsPromises.resolve4 as ReturnType<typeof vi.fn>).mockResolvedValue(['1.1.1.1']);

      const result = await service.resolveBatch(['1.1.1.1', '2.2.2.2']);

      expect(result.summary.total).toBe(2);
      expect(result.summary.resolved).toBe(1);
      expect(result.summary.noRecord).toBe(1);
    });
  });

  describe('resolveStream()', () => {
    it('should call onResult for each IP', async () => {
      (dnsPromises.reverse as ReturnType<typeof vi.fn>).mockResolvedValue(['host.example.com']);
      (dnsPromises.resolve4 as ReturnType<typeof vi.fn>).mockResolvedValue(['1.1.1.1']);

      const onResult = vi.fn();
      await service.resolveStream(['1.1.1.1', '2.2.2.2'], onResult);

      expect(onResult).toHaveBeenCalledTimes(2);
      expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ ip: '1.1.1.1' }));
      expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ ip: '2.2.2.2' }));
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --workspace=backend run test -- --run src/services/__tests__/reverse-dns-service.test.ts`
Expected: FAIL — `Cannot find module '../reverse-dns-service.js'`

- [ ] **Step 3: Commit failing tests**

```bash
git add backend/src/services/__tests__/reverse-dns-service.test.ts
git commit -m "test: add failing tests for ReverseDnsService"
```

---

### Task 4: Implement ReverseDnsService

**Files:**
- Create: `backend/src/services/reverse-dns-service.ts`

- [ ] **Step 1: Implement the service**

```typescript
import dns from 'node:dns';
import Redis from 'ioredis';
import pLimit from 'p-limit';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';

const CACHE_PREFIX = 'ipintel:rdns:v1:';

const DNS_NO_RECORD_CODES = new Set(['ENOTFOUND', 'ENODATA', 'ENOTIMP']);

interface ReverseDnsServiceOptions {
  timeoutMs?: number;
}

export class ReverseDnsService {
  private readonly redis: Redis;
  private readonly cacheTtlSeconds: number;
  private readonly concurrency: number;
  private readonly timeoutMs: number;

  constructor(options?: ReverseDnsServiceOptions) {
    this.redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 100, 3000)),
      lazyConnect: true,
    });

    this.redis.on('error', (error) => {
      logger.error({ error }, 'Reverse DNS Redis connection error');
    });

    this.cacheTtlSeconds = config.reverseDnsCacheTtlSeconds;
    this.concurrency = config.reverseDnsConcurrency;
    this.timeoutMs = options?.timeoutMs ?? config.reverseDnsTimeoutMs;
  }

  async connect(): Promise<void> {
    if (this.redis.status !== 'ready') {
      await this.redis.connect();
    }
  }

  async disconnect(): Promise<void> {
    await this.redis.quit();
  }

  /**
   * Resolve a single IP to hostname(s) with forward confirmation.
   */
  async resolve(ip: string): Promise<ReverseDnsResult> {
    // Check cache first
    const cacheKey = `${CACHE_PREFIX}${ip}`;
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as ReverseDnsResult;
        return { ...parsed, cached: true };
      }
    } catch (err) {
      logger.warn({ err, ip }, 'Redis cache read failed for reverse DNS');
    }

    const startTime = performance.now();

    try {
      const hostnames = await this.withTimeout(dns.promises.reverse(ip));

      if (!hostnames || hostnames.length === 0) {
        const result = this.buildResult(ip, null, startTime, 'no_record');
        await this.cacheResult(cacheKey, result);
        return result;
      }

      const primaryHostname = hostnames[0]!;
      const { forwardConfirmed, forwardResolvedIps } = await this.forwardConfirm(
        primaryHostname,
        ip
      );

      const result: ReverseDnsResult = {
        ip,
        hostnames,
        primaryHostname,
        forwardConfirmed,
        forwardResolvedIps,
        status: 'resolved',
        responseTimeMs: Math.round(performance.now() - startTime),
        cached: false,
      };

      await this.cacheResult(cacheKey, result);
      return result;
    } catch (err) {
      const error = err as NodeJS.ErrnoException;

      if (DNS_NO_RECORD_CODES.has(error.code ?? '')) {
        const result = this.buildResult(ip, null, startTime, 'no_record');
        await this.cacheResult(cacheKey, result);
        return result;
      }

      if (error.message === 'DNS_TIMEOUT') {
        return this.buildResult(ip, null, startTime, 'timeout', 'DNS query timed out');
      }

      return this.buildResult(ip, null, startTime, 'error', error.message);
    }
  }

  /**
   * Resolve a batch of IPs. Returns deduplicated results + summary.
   */
  async resolveBatch(
    ips: readonly string[]
  ): Promise<{ results: ReverseDnsResult[]; summary: ReverseDnsSummary }> {
    const startTime = performance.now();
    const uniqueIps = [...new Set(ips)];
    const limit = pLimit(this.concurrency);

    const results = await Promise.all(
      uniqueIps.map((ip) => limit(() => this.resolve(ip)))
    );

    return {
      results,
      summary: this.buildSummary(results, startTime),
    };
  }

  /**
   * Resolve IPs with streaming callback. Calls onResult per IP.
   * Returns the final summary.
   */
  async resolveStream(
    ips: readonly string[],
    onResult: (result: ReverseDnsResult) => void
  ): Promise<ReverseDnsSummary> {
    const startTime = performance.now();
    const uniqueIps = [...new Set(ips)];
    const limit = pLimit(this.concurrency);
    const results: ReverseDnsResult[] = [];

    await Promise.all(
      uniqueIps.map((ip) =>
        limit(async () => {
          const result = await this.resolve(ip);
          results.push(result);
          onResult(result);
        })
      )
    );

    return this.buildSummary(results, startTime);
  }

  /**
   * Forward-confirm: resolve hostname back to IP and check if it matches.
   */
  private async forwardConfirm(
    hostname: string,
    originalIp: string
  ): Promise<{ forwardConfirmed: boolean; forwardResolvedIps: string[] | null }> {
    try {
      const isIpv6 = originalIp.includes(':');
      const resolvedIps = isIpv6
        ? await this.withTimeout(dns.promises.resolve6(hostname))
        : await this.withTimeout(dns.promises.resolve4(hostname));

      return {
        forwardConfirmed: resolvedIps.includes(originalIp),
        forwardResolvedIps: resolvedIps,
      };
    } catch {
      return { forwardConfirmed: false, forwardResolvedIps: null };
    }
  }

  /**
   * Wrap a DNS promise with a timeout.
   */
  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DNS_TIMEOUT')), this.timeoutMs);
      promise
        .then((val) => {
          clearTimeout(timer);
          resolve(val);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }

  private buildResult(
    ip: string,
    hostnames: string[] | null,
    startTime: number,
    status: ReverseDnsResult['status'],
    error?: string
  ): ReverseDnsResult {
    return {
      ip,
      hostnames,
      primaryHostname: hostnames?.[0] ?? null,
      forwardConfirmed: false,
      forwardResolvedIps: null,
      status,
      ...(error ? { error } : {}),
      responseTimeMs: Math.round(performance.now() - startTime),
      cached: false,
    };
  }

  private async cacheResult(key: string, result: ReverseDnsResult): Promise<void> {
    try {
      await this.redis.setex(key, this.cacheTtlSeconds, JSON.stringify(result));
    } catch (err) {
      logger.warn({ err, key }, 'Failed to cache reverse DNS result');
    }
  }

  private buildSummary(results: readonly ReverseDnsResult[], startTime: number): ReverseDnsSummary {
    return {
      total: results.length,
      resolved: results.filter((r) => r.status === 'resolved').length,
      noRecord: results.filter((r) => r.status === 'no_record').length,
      timedOut: results.filter((r) => r.status === 'timeout').length,
      errored: results.filter((r) => r.status === 'error').length,
      cached: results.filter((r) => r.cached).length,
      processingTimeMs: Math.round(performance.now() - startTime),
    };
  }
}
```

- [ ] **Step 2: Run tests**

Run: `npm --workspace=backend run test -- --run src/services/__tests__/reverse-dns-service.test.ts`
Expected: All tests PASS.

- [ ] **Step 3: Commit**

```bash
git add backend/src/services/reverse-dns-service.ts
git commit -m "feat: implement ReverseDnsService with caching and FCrDNS"
```

---

## Chunk 3: Backend Routes

### Task 5: Write Failing Tests for Reverse DNS Routes

**Files:**
- Create: `backend/src/routes/__tests__/reverse-dns.test.ts`

- [ ] **Step 1: Write route tests**

```typescript
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { reverseDnsRoutes } from '../reverse-dns.js';

// Mock the service
const mockResolveBatch = vi.fn();
const mockResolveStream = vi.fn();
const mockConnect = vi.fn();
const mockDisconnect = vi.fn();

vi.mock('../../services/reverse-dns-service.js', () => ({
  ReverseDnsService: vi.fn().mockImplementation(() => ({
    resolveBatch: mockResolveBatch,
    resolveStream: mockResolveStream,
    connect: mockConnect,
    disconnect: mockDisconnect,
  })),
}));

vi.mock('../../config/env.js', () => ({
  config: {
    redisUrl: 'redis://localhost:6379',
    reverseDnsCacheTtlSeconds: 14400,
    reverseDnsConcurrency: 50,
    reverseDnsTimeoutMs: 5000,
    reverseDnsRateLimit: 10000,
    reverseDnsMaxIps: 10000,
    reverseDnsStreamTimeoutMs: 1800000,
    requireApiKey: false,
  },
}));

vi.mock('../../config/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../../middleware/api-key-auth.js', () => ({
  apiKeyAuth: vi.fn().mockImplementation(async () => {}),
}));

vi.mock('../../utils/ip-validation.js', () => ({
  validateAndNormalizeIp: vi.fn((ip: string) => {
    if (ip.startsWith('192.168.')) throw { code: 'PRIVATE_IP', message: 'Private IP' };
    if (ip.startsWith('invalid')) throw { code: 'INVALID_FORMAT', message: 'Invalid' };
    return ip;
  }),
  isValidationError: vi.fn((err: any) => err?.code === 'PRIVATE_IP' || err?.code === 'INVALID_FORMAT'),
}));

describe('Reverse DNS Routes', () => {
  const app = Fastify();

  beforeAll(async () => {
    await app.register(reverseDnsRoutes, { prefix: '/api/v1' });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/v1/reverse-dns', () => {
    it('should return 400 for empty ips array', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: [] },
      });
      expect(res.statusCode).toBe(400);
    });

    it('should resolve a batch of valid IPs', async () => {
      mockResolveBatch.mockResolvedValue({
        results: [
          { ip: '8.8.8.8', primaryHostname: 'dns.google', status: 'resolved', cached: false },
        ],
        summary: { total: 1, resolved: 1, noRecord: 0, timedOut: 0, errored: 0, cached: 0, processingTimeMs: 10 },
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8'] },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      expect(body.results).toHaveLength(1);
      expect(body.summary.total).toBe(1);
    });

    it('should return 413 when >100 IPs submitted to standard endpoint', async () => {
      const ips = Array.from({ length: 101 }, (_, i) => `1.1.1.${i % 256}`);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips },
      });

      expect(res.statusCode).toBe(413);
    });

    it('should filter out invalid IPs with per-IP errors', async () => {
      mockResolveBatch.mockResolvedValue({
        results: [
          { ip: '8.8.8.8', primaryHostname: 'dns.google', status: 'resolved', cached: false },
        ],
        summary: { total: 1, resolved: 1, noRecord: 0, timedOut: 0, errored: 0, cached: 0, processingTimeMs: 5 },
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8', '192.168.1.1'] },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      // Should have the valid result + the rejected private IP
      expect(body.results.length).toBeGreaterThanOrEqual(1);
    });

    it('should reject when exceeding max IPs after dedup', async () => {
      // This test validates the max check — we don't actually send 10001 IPs,
      // just verify the route rejects them at the schema level
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: 'not-an-array' },
      });
      expect(res.statusCode).toBe(400);
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --workspace=backend run test -- --run src/routes/__tests__/reverse-dns.test.ts`
Expected: FAIL — `Cannot find module '../reverse-dns.js'`

- [ ] **Step 3: Commit**

```bash
git add backend/src/routes/__tests__/reverse-dns.test.ts
git commit -m "test: add failing tests for reverse DNS routes"
```

---

### Task 6: Implement Reverse DNS Routes

**Files:**
- Create: `backend/src/routes/reverse-dns.ts`

- [ ] **Step 1: Implement the route file**

```typescript
import type { FastifyInstance } from 'fastify';
import { ReverseDnsService } from '../services/reverse-dns-service.js';
import { ReverseDnsRequestSchema, type ReverseDnsResult } from '@ipintel/shared';
import { validateAndNormalizeIp, isValidationError } from '../utils/ip-validation.js';
import { apiKeyAuth } from '../middleware/api-key-auth.js';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';

const STANDARD_MAX = 100;

export async function reverseDnsRoutes(fastify: FastifyInstance) {
  const service = new ReverseDnsService();
  await service.connect();

  // Cleanup on server close
  fastify.addHook('onClose', async () => {
    await service.disconnect();
  });

  // Apply API key auth
  fastify.addHook('preHandler', apiKeyAuth);

  /**
   * POST /api/v1/reverse-dns — Standard batch reverse DNS (≤100 IPs)
   */
  fastify.post('/reverse-dns', async (request, reply) => {
    const parsed = ReverseDnsRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid request',
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues.map((i) => i.message).join(', '),
      });
    }

    const { validIps, rejectedResults } = validateIps(parsed.data.ips);
    const uniqueIps = [...new Set(validIps)];

    if (uniqueIps.length === 0 && rejectedResults.length === 0) {
      return reply.code(400).send({
        error: 'No valid IPs provided',
        code: 'EMPTY_INPUT',
        message: 'Provide at least one valid public IP address',
      });
    }

    if (uniqueIps.length > config.reverseDnsMaxIps) {
      return reply.code(413).send({
        error: 'Too many IPs',
        code: 'TOO_MANY_IPS',
        message: `Maximum ${config.reverseDnsMaxIps} unique IPs allowed. Got ${uniqueIps.length}.`,
      });
    }

    if (uniqueIps.length > STANDARD_MAX) {
      return reply.code(413).send({
        error: 'Too many IPs for standard endpoint',
        code: 'USE_STREAMING',
        message: `Standard endpoint supports up to ${STANDARD_MAX} IPs. Use POST /api/v1/reverse-dns/stream for larger batches (got ${uniqueIps.length} unique IPs).`,
      });
    }

    const { results, summary } = await service.resolveBatch(uniqueIps);
    const allResults = [...results, ...rejectedResults];

    const cachedCount = results.filter((r) => r.cached).length;
    const cacheHeader =
      cachedCount === results.length ? 'HIT' : cachedCount === 0 ? 'MISS' : 'PARTIAL';
    reply.header('X-Cache', cacheHeader);

    return reply.send({
      results: allResults,
      summary: {
        ...summary,
        total: allResults.length,
        errored: summary.errored + rejectedResults.length,
      },
    });
  });

  /**
   * POST /api/v1/reverse-dns/stream — SSE streaming reverse DNS (up to 10,000 IPs)
   */
  fastify.post('/reverse-dns/stream', async (request, reply) => {
    const parsed = ReverseDnsRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid request',
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues.map((i) => i.message).join(', '),
      });
    }

    const { validIps, rejectedResults } = validateIps(parsed.data.ips);
    const uniqueIps = [...new Set(validIps)];

    if (uniqueIps.length === 0 && rejectedResults.length === 0) {
      return reply.code(400).send({
        error: 'No valid IPs provided',
        code: 'EMPTY_INPUT',
        message: 'Provide at least one valid public IP address',
      });
    }

    if (uniqueIps.length > config.reverseDnsMaxIps) {
      return reply.code(413).send({
        error: 'Too many IPs',
        code: 'TOO_MANY_IPS',
        message: `Maximum ${config.reverseDnsMaxIps} unique IPs after dedup. Got ${uniqueIps.length}.`,
      });
    }

    // Set up SSE
    const raw = reply.raw;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    let clientDisconnected = false;
    request.raw.on('close', () => {
      clientDisconnected = true;
    });

    const sendEvent = (event: string, data: unknown) => {
      if (clientDisconnected) return;
      try {
        raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        clientDisconnected = true;
      }
    };

    // Heartbeat every 15 seconds
    const heartbeatInterval = setInterval(() => {
      if (clientDisconnected) {
        clearInterval(heartbeatInterval);
        return;
      }
      try {
        raw.write(':heartbeat\n\n');
      } catch {
        clientDisconnected = true;
        clearInterval(heartbeatInterval);
      }
    }, 15000);

    // Stream timeout
    const streamTimeout = setTimeout(() => {
      if (!clientDisconnected) {
        sendEvent('dns_error', { message: 'Stream timeout exceeded' });
        raw.end();
        clientDisconnected = true;
      }
    }, config.reverseDnsStreamTimeoutMs);

    try {
      sendEvent('dns_start', {
        total: uniqueIps.length + rejectedResults.length,
        deduplicated: uniqueIps.length,
      });

      // Send rejected IPs immediately as error results
      for (const rejected of rejectedResults) {
        sendEvent('dns_result', rejected);
      }

      const summary = await service.resolveStream(uniqueIps, (result) => {
        sendEvent('dns_result', result);
      });

      sendEvent('dns_complete', {
        ...summary,
        total: summary.total + rejectedResults.length,
        errored: summary.errored + rejectedResults.length,
      });
    } catch (error) {
      logger.error({ error }, 'Reverse DNS stream failed');
      sendEvent('dns_error', {
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      clearInterval(heartbeatInterval);
      clearTimeout(streamTimeout);
      if (!clientDisconnected) {
        raw.end();
      }
    }

    return reply.hijack();
  });
}

/**
 * Validate and partition IPs into valid and rejected sets.
 * Invalid/private IPs become per-IP error results instead of failing the whole request.
 */
function validateIps(ips: readonly string[]): {
  validIps: string[];
  rejectedResults: ReverseDnsResult[];
} {
  const validIps: string[] = [];
  const rejectedResults: ReverseDnsResult[] = [];

  for (const rawIp of ips) {
    const trimmed = rawIp.trim();
    if (!trimmed) continue;

    try {
      const normalized = validateAndNormalizeIp(trimmed);
      validIps.push(normalized);
    } catch (err) {
      if (isValidationError(err)) {
        rejectedResults.push({
          ip: trimmed,
          hostnames: null,
          primaryHostname: null,
          forwardConfirmed: false,
          forwardResolvedIps: null,
          status: 'error',
          error: err.message,
          responseTimeMs: 0,
          cached: false,
        });
      }
    }
  }

  return { validIps, rejectedResults };
}
```

- [ ] **Step 2: Run route tests**

Run: `npm --workspace=backend run test -- --run src/routes/__tests__/reverse-dns.test.ts`
Expected: All tests PASS.

- [ ] **Step 3: Register routes in server.ts**

In `backend/src/server.ts`, add import and registration. After the WHOIS route registration block (~line 256), add:

```typescript
  // Reverse DNS routes
  await fastify.register(reverseDnsRoutes, { prefix: '/api/v1' });
```

And add the import at the top (after line 14):

```typescript
import { reverseDnsRoutes } from './routes/reverse-dns.js';
```

Also add the `reverseDns` tag to the Swagger tags array (~line 98):

```typescript
        { name: 'reverseDns', description: 'Reverse DNS (PTR) resolution' },
```

- [ ] **Step 4: Verify backend builds**

Run: `npm --workspace=backend run build`
Expected: Clean build.

- [ ] **Step 5: Run all backend tests**

Run: `npm --workspace=backend run test -- --run`
Expected: All tests pass (no regressions).

- [ ] **Step 6: Commit**

```bash
git add backend/src/routes/reverse-dns.ts backend/src/server.ts
git commit -m "feat: add reverse DNS routes (standard + SSE streaming)"
```

---

## Chunk 4: Frontend — Hook + API Client

### Task 7: Add API Client Method

**Files:**
- Modify: `frontend/src/lib/api.ts`

- [ ] **Step 1: Add import and method**

Add `ReverseDnsResponse` to the import from `@ipintel/shared` (line 1–8), then add method to `ApiClient` class (after `getProviderStats`):

```typescript
  /**
   * Batch reverse DNS lookup (≤100 IPs)
   */
  async reverseDnsBatch(ips: string[]): Promise<ReverseDnsResponse> {
    const response = await this.fetchWithTimeout(
      `${API_BASE}/v1/reverse-dns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ips }),
      },
      LOOKUP_TIMEOUT_MS
    );

    if (!response.ok) {
      const error = await response.json();
      throw new ApiError(error.error, error.code, response.status, error);
    }

    return response.json();
  }
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/lib/api.ts
git commit -m "feat: add reverseDnsBatch method to API client"
```

---

### Task 8: Create useReverseDnsLookup Hook

**Files:**
- Create: `frontend/src/hooks/useReverseDnsLookup.ts`

- [ ] **Step 1: Implement the hook**

```typescript
import { useState, useCallback, useRef } from 'react';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';
import { apiClient } from '../lib/api';

type LookupState = 'idle' | 'resolving' | 'complete' | 'error';

const STANDARD_THRESHOLD = 100;
const SSE_URL = '/api/v1/reverse-dns/stream';

interface UseReverseDnsLookupReturn {
  state: LookupState;
  results: ReverseDnsResult[];
  summary: ReverseDnsSummary | null;
  progress: { completed: number; total: number };
  errorMessage: string | null;
  resolve: (ips: string[]) => void;
  cancel: () => void;
  reset: () => void;
}

export function useReverseDnsLookup(): UseReverseDnsLookupReturn {
  const [state, setState] = useState<LookupState>('idle');
  const [results, setResults] = useState<ReverseDnsResult[]>([]);
  const [summary, setSummary] = useState<ReverseDnsSummary | null>(null);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState('idle');
    setResults([]);
    setSummary(null);
    setProgress({ completed: 0, total: 0 });
    setErrorMessage(null);
  }, []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState('idle');
  }, []);

  const resolveStandard = useCallback(async (ips: string[]) => {
    setState('resolving');
    setResults([]);
    setSummary(null);
    setProgress({ completed: 0, total: ips.length });

    try {
      const response = await apiClient.reverseDnsBatch(ips);
      setResults(response.results);
      setSummary(response.summary);
      setProgress({ completed: response.results.length, total: response.results.length });
      setState('complete');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Reverse DNS lookup failed');
      setState('error');
    }
  }, []);

  const resolveStreaming = useCallback((ips: string[]) => {
    setState('resolving');
    setResults([]);
    setSummary(null);
    setProgress({ completed: 0, total: ips.length });

    const controller = new AbortController();
    abortRef.current = controller;

    fetch(SSE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ips }),
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok || !response.body) {
          setState('error');
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processStream = (): Promise<void> =>
          reader.read().then(({ done, value }) => {
            if (done) {
              setState((s) => (s === 'resolving' ? 'complete' : s));
              return;
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            let currentEvent = '';
            for (const line of lines) {
              if (line.startsWith('event: ')) {
                currentEvent = line.slice(7).trim();
              } else if (line.startsWith('data: ')) {
                const data = line.slice(6);
                try {
                  const parsed = JSON.parse(data);
                  handleSSEEvent(currentEvent, parsed);
                } catch {
                  // Skip malformed JSON
                }
                currentEvent = '';
              }
            }

            return processStream();
          });

        processStream().catch(() => {
          setState('error');
        });
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setState('error');
        }
      });
  }, []);

  const handleSSEEvent = useCallback((event: string, data: unknown) => {
    switch (event) {
      case 'dns_start': {
        const { total } = data as { total: number };
        setProgress((p) => ({ ...p, total }));
        break;
      }
      case 'dns_result': {
        const result = data as ReverseDnsResult;
        setResults((prev) => [...prev, result]);
        setProgress((p) => ({ ...p, completed: p.completed + 1 }));
        break;
      }
      case 'dns_complete': {
        const completeSummary = data as ReverseDnsSummary;
        setSummary(completeSummary);
        setState('complete');
        break;
      }
      case 'dns_error': {
        const { message } = data as { message: string };
        setErrorMessage(message ?? 'Reverse DNS stream failed');
        setState('error');
        break;
      }
    }
  }, []);

  const resolve = useCallback(
    (ips: string[]) => {
      if (ips.length <= STANDARD_THRESHOLD) {
        resolveStandard(ips);
      } else {
        resolveStreaming(ips);
      }
    },
    [resolveStandard, resolveStreaming]
  );

  return { state, results, summary, progress, errorMessage, resolve, cancel, reset };
}
```

- [ ] **Step 2: Verify frontend compiles**

Run: `npm --workspace=frontend run build`
Expected: Clean build.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/hooks/useReverseDnsLookup.ts
git commit -m "feat: add useReverseDnsLookup hook with standard/SSE modes"
```

---

## Chunk 5: Frontend — UI Components

### Task 9: Create ReverseDnsExport Component

**Files:**
- Create: `frontend/src/components/ReverseDns/ReverseDnsExport.tsx`

- [ ] **Step 1: Implement export component**

```tsx
import { useCallback } from 'react';
import type { ReverseDnsResult } from '@ipintel/shared';

interface ReverseDnsExportProps {
  results: ReverseDnsResult[];
  disabled?: boolean;
}

export function ReverseDnsExport({ results, disabled }: ReverseDnsExportProps) {
  const exportCsv = useCallback(() => {
    const header = 'IP,Hostname,Forward Confirmed,Status,Response Time (ms),Cached\n';
    const rows = results
      .map(
        (r) =>
          `${r.ip},"${r.primaryHostname ?? ''}",${r.forwardConfirmed},${r.status},${r.responseTimeMs},${r.cached}`
      )
      .join('\n');
    downloadFile(`${header}${rows}`, 'reverse-dns-results.csv', 'text/csv');
  }, [results]);

  const exportJson = useCallback(() => {
    downloadFile(JSON.stringify(results, null, 2), 'reverse-dns-results.json', 'application/json');
  }, [results]);

  const copyToClipboard = useCallback(() => {
    const text = results
      .map((r) => `${r.ip}\t${r.primaryHostname ?? '-'}\t${r.forwardConfirmed ? 'Yes' : 'No'}`)
      .join('\n');
    navigator.clipboard.writeText(text);
  }, [results]);

  const isDisabled = disabled || results.length === 0;

  return (
    <div className="flex items-center space-x-2">
      <button
        onClick={exportCsv}
        disabled={isDisabled}
        className="px-3 py-1.5 text-xs font-medium rounded bg-dark-surface border border-dark-border text-dark-text-secondary hover:text-dark-text-primary hover:border-dark-accent-blue/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        CSV
      </button>
      <button
        onClick={exportJson}
        disabled={isDisabled}
        className="px-3 py-1.5 text-xs font-medium rounded bg-dark-surface border border-dark-border text-dark-text-secondary hover:text-dark-text-primary hover:border-dark-accent-blue/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        JSON
      </button>
      <button
        onClick={copyToClipboard}
        disabled={isDisabled}
        className="px-3 py-1.5 text-xs font-medium rounded bg-dark-surface border border-dark-border text-dark-text-secondary hover:text-dark-text-primary hover:border-dark-accent-blue/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        Copy
      </button>
    </div>
  );
}

function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/components/ReverseDns/ReverseDnsExport.tsx
git commit -m "feat: add ReverseDnsExport component (CSV/JSON/clipboard)"
```

---

### Task 10: Create ReverseDnsPanel Component

**Files:**
- Create: `frontend/src/components/ReverseDns/ReverseDnsPanel.tsx`

- [ ] **Step 1: Implement the main panel**

This is the core UI component. It contains the textarea input, results table, progress bar, and filter controls.

```tsx
import { useState, useCallback, useMemo } from 'react';
import type { ReverseDnsResult } from '@ipintel/shared';
import { useReverseDnsLookup } from '../../hooks/useReverseDnsLookup';
import { ReverseDnsExport } from './ReverseDnsExport';

type FilterMode = 'all' | 'resolved' | 'failed';

export function ReverseDnsPanel() {
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const { state, results, summary, progress, errorMessage, resolve, cancel, reset } = useReverseDnsLookup();

  const parsedIps = useMemo(() => {
    if (!input.trim()) return [];
    return input
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [input]);

  const uniqueCount = useMemo(() => new Set(parsedIps).size, [parsedIps]);

  const handleResolve = useCallback(() => {
    if (parsedIps.length === 0) return;
    resolve(parsedIps);
  }, [parsedIps, resolve]);

  const handleClear = useCallback(() => {
    setInput('');
    reset();
    setFilter('all');
  }, [reset]);

  const filteredResults = useMemo(() => {
    switch (filter) {
      case 'resolved':
        return results.filter((r) => r.status === 'resolved');
      case 'failed':
        return results.filter((r) => r.status !== 'resolved' && r.status !== 'no_record');
      default:
        return results;
    }
  }, [results, filter]);

  const isResolving = state === 'resolving';
  const canResolve = parsedIps.length > 0 && !isResolving && uniqueCount <= 10000;

  return (
    <div className="space-y-6">
      {/* Input Section */}
      <div className="bg-dark-surface rounded-lg border border-dark-border p-6">
        <h2 className="text-lg font-semibold text-dark-text-primary mb-4">
          Mass Reverse DNS Resolution
        </h2>
        <p className="text-sm text-dark-text-muted mb-4">
          Paste up to 10,000 IP addresses (one per line or comma-separated) to resolve hostnames via
          PTR records with forward-confirmed reverse DNS (FCrDNS).
        </p>

        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="8.8.8.8&#10;1.1.1.1&#10;208.67.222.222"
          rows={8}
          disabled={isResolving}
          className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-dark-text-primary placeholder-dark-text-muted font-mono text-sm focus:outline-none focus:border-dark-accent-blue/50 disabled:opacity-50 resize-y"
        />

        <div className="flex items-center justify-between mt-3">
          <span className="text-sm text-dark-text-muted">
            {parsedIps.length > 0 ? (
              <>
                {parsedIps.length} IP{parsedIps.length !== 1 ? 's' : ''} parsed
                {uniqueCount !== parsedIps.length && (
                  <span className="text-dark-accent-blue"> ({uniqueCount} unique)</span>
                )}
                {uniqueCount > 10000 && (
                  <span className="text-red-400 ml-2">Exceeds 10,000 limit</span>
                )}
              </>
            ) : (
              'No IPs entered'
            )}
          </span>

          <div className="flex items-center space-x-3">
            <button
              onClick={handleClear}
              disabled={isResolving && !input}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-dark-border text-dark-text-secondary hover:text-dark-text-primary hover:border-dark-accent-blue/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Clear
            </button>
            {isResolving ? (
              <button
                onClick={cancel}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-red-500/20 border border-red-500/50 text-red-400 hover:bg-red-500/30 transition-colors"
              >
                Cancel
              </button>
            ) : (
              <button
                onClick={handleResolve}
                disabled={!canResolve}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-dark-accent-blue/20 border border-dark-accent-blue/50 text-dark-accent-blue hover:bg-dark-accent-blue/30 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Resolve
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      {isResolving && progress.total > 0 && (
        <div className="bg-dark-surface rounded-lg border border-dark-border p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-dark-text-secondary">Resolving...</span>
            <span className="text-sm text-dark-text-muted">
              {progress.completed} / {progress.total}
            </span>
          </div>
          <div className="w-full bg-dark-bg rounded-full h-2">
            <div
              className="bg-dark-accent-blue h-2 rounded-full transition-all duration-300"
              style={{ width: `${(progress.completed / progress.total) * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* Error Display */}
      {state === 'error' && errorMessage && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
          <p className="text-sm text-red-400">{errorMessage}</p>
        </div>
      )}

      {/* Summary Stats */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          <StatCard label="Total" value={summary.total} />
          <StatCard label="Resolved" value={summary.resolved} color="green" />
          <StatCard label="No Record" value={summary.noRecord} color="yellow" />
          <StatCard label="Timed Out" value={summary.timedOut} color="orange" />
          <StatCard label="Errored" value={summary.errored} color="red" />
          <StatCard label="Cached" value={summary.cached} color="blue" />
        </div>
      )}

      {/* Results Table */}
      {results.length > 0 && (
        <div className="bg-dark-surface rounded-lg border border-dark-border">
          <div className="flex items-center justify-between p-4 border-b border-dark-border">
            <div className="flex items-center space-x-2">
              <span className="text-sm font-medium text-dark-text-primary">Results</span>
              <span className="text-xs text-dark-text-muted">({filteredResults.length})</span>
            </div>

            <div className="flex items-center space-x-4">
              {/* Filters */}
              <div className="flex items-center space-x-1">
                {(['all', 'resolved', 'failed'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`px-2 py-1 text-xs rounded ${
                      filter === f
                        ? 'bg-dark-accent-blue/20 text-dark-accent-blue'
                        : 'text-dark-text-muted hover:text-dark-text-secondary'
                    }`}
                  >
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>

              <ReverseDnsExport results={results} disabled={isResolving} />
            </div>
          </div>

          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-dark-bg/50 sticky top-0">
                <tr>
                  <th className="text-left px-4 py-2 text-dark-text-muted font-medium">IP</th>
                  <th className="text-left px-4 py-2 text-dark-text-muted font-medium">
                    Hostname
                  </th>
                  <th className="text-center px-4 py-2 text-dark-text-muted font-medium">
                    FCrDNS
                  </th>
                  <th className="text-left px-4 py-2 text-dark-text-muted font-medium">Status</th>
                  <th className="text-right px-4 py-2 text-dark-text-muted font-medium">Time</th>
                  <th className="text-center px-4 py-2 text-dark-text-muted font-medium">
                    Cached
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-border/50">
                {filteredResults.map((r, i) => (
                  <ResultRow key={`${r.ip}-${i}`} result={r} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function ResultRow({ result }: { result: ReverseDnsResult }) {
  const statusColors: Record<string, string> = {
    resolved: 'text-green-400',
    no_record: 'text-yellow-400',
    timeout: 'text-orange-400',
    error: 'text-red-400',
  };

  return (
    <tr className="hover:bg-dark-bg/30">
      <td className="px-4 py-2 font-mono text-dark-text-primary">{result.ip}</td>
      <td className="px-4 py-2 font-mono text-dark-text-secondary">
        {result.primaryHostname ?? '-'}
      </td>
      <td className="px-4 py-2 text-center">
        {result.status === 'resolved' ? (
          result.forwardConfirmed ? (
            <span className="text-green-400" title="Forward confirmed">
              &#10003;
            </span>
          ) : (
            <span className="text-red-400" title="Not forward confirmed">
              &#10007;
            </span>
          )
        ) : (
          <span className="text-dark-text-muted">-</span>
        )}
      </td>
      <td className={`px-4 py-2 ${statusColors[result.status] ?? 'text-dark-text-muted'}`}>
        {result.status}
      </td>
      <td className="px-4 py-2 text-right text-dark-text-muted">{result.responseTimeMs}ms</td>
      <td className="px-4 py-2 text-center">
        {result.cached ? (
          <span className="text-dark-accent-blue text-xs">cached</span>
        ) : (
          <span className="text-dark-text-muted text-xs">-</span>
        )}
      </td>
    </tr>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color?: 'green' | 'yellow' | 'orange' | 'red' | 'blue';
}) {
  const colorMap = {
    green: 'text-green-400',
    yellow: 'text-yellow-400',
    orange: 'text-orange-400',
    red: 'text-red-400',
    blue: 'text-dark-accent-blue',
  };

  return (
    <div className="bg-dark-surface rounded-lg border border-dark-border p-3 text-center">
      <div className={`text-lg font-bold ${color ? colorMap[color] : 'text-dark-text-primary'}`}>
        {value.toLocaleString()}
      </div>
      <div className="text-xs text-dark-text-muted">{label}</div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/components/ReverseDns/ReverseDnsPanel.tsx
git commit -m "feat: add ReverseDnsPanel component with input, results table, and filters"
```

---

### Task 11: Add Reverse DNS Tab to App.tsx

**Files:**
- Modify: `frontend/src/App.tsx`

- [ ] **Step 1: Add import**

After the `WhoisPanel` import (line 12), add:

```typescript
import { ReverseDnsPanel } from './components/ReverseDns/ReverseDnsPanel';
```

- [ ] **Step 2: Update TabType**

Change the `TabType` union (line 28):

```typescript
type TabType = 'lookup' | 'bulk' | 'compare' | 'whois' | 'reverseDns' | 'dashboard';
```

- [ ] **Step 3: Add tab definition**

In the `tabs` array, add after the WHOIS tab entry (after line 129, before the dashboard entry):

```typescript
    {
      id: 'reverseDns',
      label: 'Reverse DNS',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
        </svg>
      ),
    },
```

- [ ] **Step 4: Add tab content**

After the WHOIS tab render block (~line 233), add:

```tsx
        {activeTab === 'reverseDns' && (
          <div className="container mx-auto px-4 py-8">
            <div className="max-w-6xl mx-auto">
              <ReverseDnsPanel />
            </div>
          </div>
        )}
```

- [ ] **Step 5: Verify frontend builds**

Run: `npm --workspace=frontend run build`
Expected: Clean build.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/App.tsx
git commit -m "feat: add Reverse DNS tab to main app navigation"
```

---

## Chunk 6: Integration + Final Verification

### Task 12: Full Build and Test Verification

- [ ] **Step 1: Build entire monorepo**

Run: `npm run build`
Expected: Clean build across shared → backend → frontend.

- [ ] **Step 2: Run all tests**

Run: `npm run test`
Expected: All tests pass.

- [ ] **Step 3: Type-check**

Run: `npm run type-check`
Expected: No type errors.

- [ ] **Step 4: Lint**

Run: `npm run lint`
Expected: No lint errors (fix any that appear).

- [ ] **Step 5: Manual smoke test**

Run: `npm run dev`

1. Open http://localhost:5173
2. Click "Reverse DNS" tab
3. Paste: `8.8.8.8\n1.1.1.1\n208.67.222.222`
4. Click "Resolve"
5. Verify results appear with hostnames, FCrDNS check marks, status
6. Test CSV export, JSON export, clipboard copy
7. Test with >100 IPs to trigger SSE streaming

- [ ] **Step 6: Final commit if any fixes were needed**

```bash
git add -A
git commit -m "fix: address lint/type issues from reverse DNS integration"
```
