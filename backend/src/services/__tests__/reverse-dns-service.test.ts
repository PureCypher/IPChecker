import { describe, it, expect, vi, beforeEach } from 'vitest';

// Hoist mock fns so they're available in vi.mock() factories
const { mockRedisGet, mockRedisSetex, mockRedisQuit, mockReverse, mockResolve4, mockResolve6 } =
  vi.hoisted(() => ({
    mockRedisGet: vi.fn(),
    mockRedisSetex: vi.fn(),
    mockRedisQuit: vi.fn(),
    mockReverse: vi.fn(),
    mockResolve4: vi.fn(),
    mockResolve6: vi.fn(),
  }));

vi.mock('ioredis', () => ({
  default: vi.fn(function (this: {
    get: typeof mockRedisGet;
    setex: typeof mockRedisSetex;
    quit: typeof mockRedisQuit;
  }) {
    this.get = mockRedisGet;
    this.setex = mockRedisSetex;
    this.quit = mockRedisQuit;
  }),
}));

vi.mock('node:dns', () => ({
  default: {
    promises: {
      reverse: mockReverse,
      resolve4: mockResolve4,
      resolve6: mockResolve6,
    },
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

vi.mock('../../config/env.js', () => ({
  config: {
    reverseDnsCacheTtlSeconds: 14400,
    reverseDnsConcurrency: 50,
    reverseDnsTimeoutMs: 5000,
    reverseDnsMaxIps: 10000,
    reverseDnsStreamTimeoutMs: 1800000,
    redisUrl: 'redis://localhost:6379',
  },
}));

import { ReverseDnsService } from '../reverse-dns-service.js';

describe('ReverseDnsService', () => {
  let service: ReverseDnsService;

  beforeEach(() => {
    vi.clearAllMocks();
    // Default: cache miss
    mockRedisGet.mockResolvedValue(null);
    mockRedisSetex.mockResolvedValue('OK');
    mockRedisQuit.mockResolvedValue('OK');
    // Default: no DNS errors
    service = new ReverseDnsService({ timeoutMs: 5000 });
  });

  describe('resolve()', () => {
    it('should resolve IP to hostname with forward confirmation when hostname resolves back to same IP', async () => {
      mockReverse.mockResolvedValue(['dns.google']);
      mockResolve4.mockResolvedValue(['8.8.8.8']);

      const result = await service.resolve('8.8.8.8');

      expect(result.ip).toBe('8.8.8.8');
      expect(result.status).toBe('resolved');
      expect(result.hostnames).toContain('dns.google');
      expect(result.primaryHostname).toBe('dns.google');
      expect(result.forwardConfirmed).toBe(true);
      expect(result.forwardResolvedIps).toContain('8.8.8.8');
      expect(result.cached).toBe(false);
    });

    it('should set forwardConfirmed=false when hostname resolves to different IP', async () => {
      mockReverse.mockResolvedValue(['somehost.example.com']);
      mockResolve4.mockResolvedValue(['1.2.3.4']); // different from 8.8.8.8

      const result = await service.resolve('8.8.8.8');

      expect(result.status).toBe('resolved');
      expect(result.forwardConfirmed).toBe(false);
    });

    it('should return status=no_record when PTR lookup returns ENOTFOUND', async () => {
      const err = Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
      mockReverse.mockRejectedValue(err);

      const result = await service.resolve('192.0.2.1');

      expect(result.status).toBe('no_record');
      expect(result.hostnames).toBeNull();
      expect(result.primaryHostname).toBeNull();
    });

    it('should return status=timeout on DNS timeout', async () => {
      // Simulate a very slow DNS that exceeds timeout
      mockReverse.mockImplementation(
        () => new Promise((_resolve) => setTimeout(_resolve, 999999))
      );

      const slowService = new ReverseDnsService({ timeoutMs: 10 });
      const result = await slowService.resolve('10.0.0.1');

      expect(result.status).toBe('timeout');
      expect(result.hostnames).toBeNull();
    });

    it('should return status=error on unexpected DNS error (SERVFAIL)', async () => {
      const err = Object.assign(new Error('SERVFAIL'), { code: 'ESERVFAIL' });
      mockReverse.mockRejectedValue(err);

      const result = await service.resolve('10.0.0.2');

      expect(result.status).toBe('error');
      expect(result.error).toBeTruthy();
    });

    it('should return cached result on Redis cache hit and NOT call dns.reverse', async () => {
      const cachedResult = {
        ip: '8.8.8.8',
        hostnames: ['dns.google'],
        primaryHostname: 'dns.google',
        forwardConfirmed: true,
        forwardResolvedIps: ['8.8.8.8'],
        status: 'resolved',
        responseTimeMs: 5,
        cached: false,
      };
      mockRedisGet.mockResolvedValue(JSON.stringify(cachedResult));

      const result = await service.resolve('8.8.8.8');

      expect(result.cached).toBe(true);
      expect(result.primaryHostname).toBe('dns.google');
      expect(mockReverse).not.toHaveBeenCalled();
    });

    it('should cache results in Redis after resolve', async () => {
      mockReverse.mockResolvedValue(['dns.google']);
      mockResolve4.mockResolvedValue(['8.8.8.8']);

      await service.resolve('8.8.8.8');

      expect(mockRedisSetex).toHaveBeenCalledOnce();
      const [key, ttl, value] = mockRedisSetex.mock.calls[0];
      expect(key).toContain('8.8.8.8');
      expect(ttl).toBe(14400);
      expect(JSON.parse(value as string)).toHaveProperty('ip', '8.8.8.8');
    });

    it('should use resolve6 for IPv6 addresses during forward confirmation', async () => {
      const ipv6 = '2001:4860:4860::8888';
      mockReverse.mockResolvedValue(['dns.google']);
      mockResolve6.mockResolvedValue([ipv6]);

      const result = await service.resolve(ipv6);

      expect(mockResolve6).toHaveBeenCalledWith('dns.google');
      expect(mockResolve4).not.toHaveBeenCalled();
      expect(result.forwardConfirmed).toBe(true);
    });
  });

  describe('resolveBatch()', () => {
    it('should deduplicate IPs — 3 identical IPs → 1 result, dns.reverse called once', async () => {
      mockReverse.mockResolvedValue(['dns.google']);
      mockResolve4.mockResolvedValue(['8.8.8.8']);

      const { results } = await service.resolveBatch(['8.8.8.8', '8.8.8.8', '8.8.8.8']);

      expect(results).toHaveLength(1);
      expect(mockReverse).toHaveBeenCalledOnce();
    });

    it('should return summary with correct counts', async () => {
      // IP 1: resolved
      mockReverse
        .mockResolvedValueOnce(['dns.google'])
        .mockRejectedValueOnce(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
      mockResolve4.mockResolvedValue(['8.8.8.8']);

      const { results, summary } = await service.resolveBatch(['8.8.8.8', '1.2.3.4']);

      expect(results).toHaveLength(2);
      expect(summary.total).toBe(2);
      expect(summary.resolved).toBe(1);
      expect(summary.noRecord).toBe(1);
      expect(summary.timedOut).toBe(0);
      expect(summary.errored).toBe(0);
    });
  });

  describe('resolveStream()', () => {
    it('should call onResult callback for each IP', async () => {
      mockReverse
        .mockResolvedValueOnce(['dns.google'])
        .mockResolvedValueOnce(['one.one.one.one']);
      mockResolve4
        .mockResolvedValueOnce(['8.8.8.8'])
        .mockResolvedValueOnce(['1.1.1.1']);

      const onResult = vi.fn();
      const summary = await service.resolveStream(['8.8.8.8', '1.1.1.1'], onResult);

      expect(onResult).toHaveBeenCalledTimes(2);
      expect(onResult.mock.calls[0][0]).toHaveProperty('ip');
      expect(summary.total).toBe(2);
    });
  });
});
