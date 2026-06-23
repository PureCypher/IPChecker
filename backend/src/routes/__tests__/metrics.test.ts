import { describe, it, expect, vi, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

// ── Mock config so tests are self-contained ───────────────────────────────────

const TEST_ADMIN_KEY = 'test-admin-key-that-is-at-least-32-chars-long!!';

vi.mock('../../config/env.js', () => ({
  config: {
    adminApiKey: TEST_ADMIN_KEY,
    nodeEnv: 'test',
  },
}));

// Import after mocks are established.
const { metricsRoutes } = await import('../metrics.js');
const { adminKeyPreHandler } = await import('../../middleware/admin-key-auth.js');

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Builds a minimal Fastify app that mirrors the server.ts wiring:
 *   - metricsRoutes registered inside a scoped plugin
 *   - adminKeyPreHandler attached to that scope as a preHandler hook
 */
async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(async (scope) => {
    scope.addHook('preHandler', adminKeyPreHandler);
    await scope.register(metricsRoutes);
  });

  await app.ready();
  return app;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GET /metrics — auth gate', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('returns 403 when X-Admin-Key header is absent', async () => {
    app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/metrics',
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe('INVALID_ADMIN_KEY');
  });

  it('returns 403 when X-Admin-Key header is wrong', async () => {
    app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { 'x-admin-key': 'not-the-right-key' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe('INVALID_ADMIN_KEY');
  });

  it('returns 403 when X-Admin-Key header is an empty string', async () => {
    app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { 'x-admin-key': '' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('returns 200 with Prometheus text body when X-Admin-Key is valid', async () => {
    app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { 'x-admin-key': TEST_ADMIN_KEY },
    });

    expect(response.statusCode).toBe(200);
    // Content-Type must be Prometheus text exposition format
    expect(response.headers['content-type']).toMatch(/text\/plain/);
    // Body contains at least one registered counter declaration
    expect(response.body).toContain('# TYPE ipintel_requests_total counter');
  });
});

// ── Unit test: 'unmatched' path label normalisation ───────────────────────────

describe('path label normalisation', () => {
  it("uses 'unmatched' when routeOptions.url is undefined", () => {
    // Mirror the inline expression from server.ts onResponse hook.
    const routeUrl: string | undefined = undefined;
    const requestUrl = '/some/raw/path?foo=bar';

    const path = routeUrl ?? 'unmatched';

    expect(path).toBe('unmatched');
    // Verify raw request URL is NOT leaked as a label
    expect(path).not.toBe(requestUrl);
  });

  it('uses routeOptions.url when it is defined', () => {
    const routeUrl: string | undefined = '/api/v1/lookup/:ip';
    const path = routeUrl ?? 'unmatched';

    expect(path).toBe('/api/v1/lookup/:ip');
  });
});
