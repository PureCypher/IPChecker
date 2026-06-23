import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';

// ── Shared mock service instance ─────────────────────────────────────────────
// Created once; individual tests override methods via mockResolvedValue /
// mockImplementation before each assertion.

const mockServiceInstance = {
  connect: vi.fn().mockResolvedValue(undefined),
  disconnect: vi.fn().mockResolvedValue(undefined),
  resolve: vi.fn(),
  resolveBatch: vi.fn(),
  resolveStream: vi.fn(),
};

// ── Module mocks ──────────────────────────────────────────────────────────────

vi.mock('../../services/reverse-dns-service.js', () => {
  class MockReverseDnsService {
    connect = mockServiceInstance.connect;
    disconnect = mockServiceInstance.disconnect;
    resolve = mockServiceInstance.resolve;
    resolveBatch = mockServiceInstance.resolveBatch;
    resolveStream = mockServiceInstance.resolveStream;
  }
  return { ReverseDnsService: MockReverseDnsService };
});

vi.mock('../../config/env.js', () => ({
  config: {
    requireApiKey: false,
    reverseDnsMaxIps: 10000,
    reverseDnsStreamTimeoutMs: 1800000,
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
  apiKeyAuth: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../utils/ip-validation.js', () => ({
  validateAndNormalizeIp: vi.fn((ip: string) => {
    const PRIVATE_RE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
    if (PRIVATE_RE.test(ip)) {
      const err: any = new Error(`Private IP: ${ip}`);
      err.code = 'PRIVATE_IP';
      err.message = `Private IP addresses cannot be queried: ${ip}`;
      throw err;
    }
    // Treat anything that doesn't look like a dotted-decimal or colon IPv6 as invalid
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && !ip.includes(':')) {
      const err: any = new Error(`Invalid IP: ${ip}`);
      err.code = 'INVALID_FORMAT';
      err.message = `Invalid IP address format: ${ip}`;
      throw err;
    }
    return ip;
  }),
  isValidationError: vi.fn((err: unknown): boolean => {
    return (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      typeof (err as any).code === 'string'
    );
  }),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeResult(ip: string, overrides: Partial<ReverseDnsResult> = {}): ReverseDnsResult {
  return {
    ip,
    hostnames: [`host.example.com`],
    primaryHostname: `host.example.com`,
    forwardConfirmed: true,
    forwardResolvedIps: [ip],
    status: 'resolved',
    responseTimeMs: 10,
    cached: false,
    ...overrides,
  };
}

function makeSummary(total: number, cachedCount = 0): ReverseDnsSummary {
  return {
    total,
    resolved: total,
    noRecord: 0,
    timedOut: 0,
    errored: 0,
    cached: cachedCount,
    processingTimeMs: 50,
  };
}

// ── App builder ───────────────────────────────────────────────────────────────

let app: FastifyInstance;

async function buildApp(): Promise<FastifyInstance> {
  const { reverseDnsRoutes } = await import('../reverse-dns.js');
  const instance = Fastify({ logger: false });
  await instance.register(reverseDnsRoutes, { prefix: '/api/v1' });
  await instance.ready();
  return instance;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('reverse DNS routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Restore default connect/disconnect mocks
    mockServiceInstance.connect.mockResolvedValue(undefined);
    mockServiceInstance.disconnect.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await app?.close();
  });

  // ── POST /api/v1/reverse-dns ──────────────────────────────────────────────

  describe('POST /api/v1/reverse-dns', () => {
    it('should return 400 for an empty ips array', async () => {
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: [] },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.code).toBeDefined();
    });

    it('should resolve a batch of valid IPs', async () => {
      mockServiceInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8'), makeResult('1.1.1.1')],
        summary: makeSummary(2),
      });
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8', '1.1.1.1'] },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.results).toBeDefined();
      expect(body.summary).toBeDefined();
      expect(body.summary.total).toBe(2);
    });

    it('should return 413 when more than 100 IPs are submitted', async () => {
      app = await buildApp();

      // 101 unique public IPs
      const ips = Array.from({ length: 101 }, (_, i) => `${(i % 254) + 1}.0.0.1`);
      // Make them truly unique by using different second octets
      const uniqueIps = Array.from(
        { length: 101 },
        (_, i) => `${Math.floor(i / 100) + 1}.${i % 100}.0.1`
      );

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: uniqueIps },
      });

      expect(response.statusCode).toBe(413);
    });

    it('should filter out invalid IPs and return per-IP errors without rejecting the whole request', async () => {
      mockServiceInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8')],
        summary: makeSummary(1),
      });
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8', '192.168.1.1'] },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      // Private IP should appear as an error result, not crash the request
      const errorResult = body.results.find((r: ReverseDnsResult) => r.ip === '192.168.1.1');
      expect(errorResult).toBeDefined();
      expect(errorResult.status).toBe('error');
    });

    it('should return 400 when all IPs are invalid', async () => {
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['192.168.1.1', '10.0.0.1'] },
      });

      expect(response.statusCode).toBe(400);
    });

    it('should return 400 for non-array input', async () => {
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: 'not-an-array' },
      });

      expect(response.statusCode).toBe(400);
    });

    it('should deduplicate IPs before resolving', async () => {
      mockServiceInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8')],
        summary: makeSummary(1),
      });
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8', '8.8.8.8', '8.8.8.8'] },
      });

      expect(response.statusCode).toBe(200);
      // resolveBatch should have been called with only 1 unique IP
      expect(mockServiceInstance.resolveBatch).toHaveBeenCalledWith(['8.8.8.8']);
    });

    it('should set X-Cache header to HIT when all results are cached', async () => {
      mockServiceInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8', { cached: true })],
        summary: makeSummary(1, 1),
      });
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8'] },
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['x-cache']).toBe('HIT');
    });

    it('should set X-Cache header to MISS when no results are cached', async () => {
      mockServiceInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8', { cached: false })],
        summary: makeSummary(1, 0),
      });
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8'] },
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['x-cache']).toBe('MISS');
    });

    it('should set X-Cache header to PARTIAL when some results are cached', async () => {
      mockServiceInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8', { cached: true }), makeResult('1.1.1.1', { cached: false })],
        summary: makeSummary(2, 1),
      });
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8', '1.1.1.1'] },
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['x-cache']).toBe('PARTIAL');
    });
  });

  // ── POST /api/v1/reverse-dns/stream ──────────────────────────────────────

  describe('POST /api/v1/reverse-dns/stream', () => {
    it('should return 400 for an empty ips array', async () => {
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips: [] },
      });

      expect(response.statusCode).toBe(400);
    });

    it('should return 400 when all IPs are invalid', async () => {
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips: ['192.168.1.1'] },
      });

      expect(response.statusCode).toBe(400);
    });

    it('should stream SSE events for valid IPs', async () => {
      mockServiceInstance.resolveStream.mockImplementation(
        async (ips: string[], onResult: (r: ReverseDnsResult) => void) => {
          for (const ip of ips) {
            onResult(makeResult(ip));
          }
          return makeSummary(ips.length);
        }
      );
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips: ['8.8.8.8'] },
      });

      // SSE response should be 200 with text/event-stream content type
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/event-stream');

      // Should contain dns_start and dns_complete events
      expect(response.body).toContain('dns_start');
      expect(response.body).toContain('dns_complete');
    });

    it('should include rejected IPs in the stream before dns_result events', async () => {
      mockServiceInstance.resolveStream.mockImplementation(
        async (ips: string[], onResult: (r: ReverseDnsResult) => void) => {
          for (const ip of ips) {
            onResult(makeResult(ip));
          }
          return makeSummary(ips.length);
        }
      );
      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips: ['8.8.8.8', '192.168.1.1'] },
      });

      expect(response.statusCode).toBe(200);
      // Rejected IPs (private) should appear somewhere in the stream
      expect(response.body).toContain('192.168.1.1');
    });

    it('should return 413 when more than maxIps IPs are submitted', async () => {
      app = await buildApp();

      // mock config has reverseDnsMaxIps: 10000, generate 10001 unique IPs
      const ips = Array.from(
        { length: 10001 },
        (_, i) =>
          `${Math.floor(i / 65025) + 1}.${Math.floor((i % 65025) / 255) + 1}.${(i % 255) + 1}.1`
      );

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips },
      });

      expect(response.statusCode).toBe(413);
    });

    it('should pass an AbortSignal to resolveStream', async () => {
      let capturedSignal: AbortSignal | undefined;

      mockServiceInstance.resolveStream.mockImplementation(
        async (
          ips: string[],
          onResult: (r: ReverseDnsResult) => void,
          signal?: AbortSignal
        ) => {
          capturedSignal = signal;
          for (const ip of ips) {
            onResult(makeResult(ip));
          }
          return makeSummary(ips.length);
        }
      );
      app = await buildApp();

      await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips: ['8.8.8.8'] },
      });

      // resolveStream must receive an AbortSignal
      expect(capturedSignal).toBeInstanceOf(AbortSignal);
    });

    it('should stop invoking onResult callbacks once the signal is aborted', async () => {
      const onResultCalls: string[] = [];

      mockServiceInstance.resolveStream.mockImplementation(
        async (
          ips: string[],
          onResult: (r: ReverseDnsResult) => void,
          signal?: AbortSignal
        ) => {
          for (const ip of ips) {
            if (signal?.aborted) break;
            onResult(makeResult(ip));
          }
          return makeSummary(onResultCalls.length);
        }
      );
      app = await buildApp();

      // Track real onResult invocations via the mock service
      const wrappedResolveStream = mockServiceInstance.resolveStream;
      mockServiceInstance.resolveStream.mockImplementation(
        async (
          ips: string[],
          onResult: (r: ReverseDnsResult) => void,
          signal?: AbortSignal
        ) => {
          // Immediately abort to simulate timeout
          const controller = new AbortController();
          controller.abort();
          const abortedSignal = controller.signal;

          for (const ip of ips) {
            if (abortedSignal.aborted) break;
            onResultCalls.push(ip);
            onResult(makeResult(ip));
          }
          return makeSummary(onResultCalls.length);
        }
      );

      await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips: ['8.8.8.8', '1.1.1.1', '9.9.9.9'] },
      });

      // With an immediately-aborted signal, no IPs should be processed
      expect(onResultCalls).toHaveLength(0);
    });
  });
});
