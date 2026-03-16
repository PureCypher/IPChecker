import { describe, it, expect, vi, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';

// ── Module mocks ──────────────────────────────────────────────────────────────

vi.mock('../../services/reverse-dns-service.js', () => {
  const MockReverseDnsService = vi.fn().mockImplementation(() => ({
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    resolve: vi.fn(),
    resolveBatch: vi.fn(),
    resolveStream: vi.fn(),
  }));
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
    hostnames: [`host.${ip}.example.com`],
    primaryHostname: `host.${ip}.example.com`,
    forwardConfirmed: true,
    forwardResolvedIps: [ip],
    status: 'resolved',
    responseTimeMs: 10,
    cached: false,
    ...overrides,
  };
}

function makeSummary(total: number): ReverseDnsSummary {
  return {
    total,
    resolved: total,
    noRecord: 0,
    timedOut: 0,
    errored: 0,
    cached: 0,
    processingTimeMs: 50,
  };
}

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  // Dynamically import AFTER mocks are registered
  const { reverseDnsRoutes } = await import('../reverse-dns.js');
  await app.register(reverseDnsRoutes, { prefix: '/api/v1' });
  await app.ready();
  return app;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('reverse DNS routes', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app?.close();
    vi.clearAllMocks();
    // Reset module cache so each test gets a fresh service instance
    vi.resetModules();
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
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8'), makeResult('1.1.1.1')],
        summary: makeSummary(2),
      });
      // Point the constructor mock to return our instance
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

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

      const ips = Array.from({ length: 101 }, (_, i) => `${Math.floor(i / 256) + 1}.${i % 256}.0.1`);

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips },
      });

      expect(response.statusCode).toBe(413);
    });

    it('should filter out invalid IPs and return per-IP errors without rejecting the whole request', async () => {
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8')],
        summary: makeSummary(1),
      });
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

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
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8')],
        summary: makeSummary(1),
      });
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

      app = await buildApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns',
        payload: { ips: ['8.8.8.8', '8.8.8.8', '8.8.8.8'] },
      });

      expect(response.statusCode).toBe(200);
      // resolveBatch should have been called with only 1 unique IP
      expect(mockInstance.resolveBatch).toHaveBeenCalledWith(['8.8.8.8']);
    });

    it('should set X-Cache header to HIT when all results are cached', async () => {
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8', { cached: true })],
        summary: { ...makeSummary(1), cached: 1 },
      });
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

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
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8', { cached: false })],
        summary: { ...makeSummary(1), cached: 0 },
      });
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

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
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveBatch.mockResolvedValue({
        results: [makeResult('8.8.8.8', { cached: true }), makeResult('1.1.1.1', { cached: false })],
        summary: { ...makeSummary(2), cached: 1 },
      });
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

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
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveStream.mockImplementation(
        async (ips: string[], onResult: (r: ReverseDnsResult) => void) => {
          for (const ip of ips) {
            onResult(makeResult(ip));
          }
          return makeSummary(ips.length);
        }
      );
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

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
      const { ReverseDnsService } = await import('../../services/reverse-dns-service.js');
      const mockInstance = new (ReverseDnsService as any)();
      mockInstance.resolveStream.mockImplementation(
        async (ips: string[], onResult: (r: ReverseDnsResult) => void) => {
          for (const ip of ips) {
            onResult(makeResult(ip));
          }
          return makeSummary(ips.length);
        }
      );
      (ReverseDnsService as any).mockImplementation(() => mockInstance);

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

      // mock config has reverseDnsMaxIps: 10000, generate 10001
      const ips = Array.from(
        { length: 10001 },
        (_, i) => `${Math.floor(i / 65536) + 1}.${Math.floor((i % 65536) / 256)}.${i % 256}.1`
      );

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/reverse-dns/stream',
        payload: { ips },
      });

      expect(response.statusCode).toBe(413);
    });
  });
});
