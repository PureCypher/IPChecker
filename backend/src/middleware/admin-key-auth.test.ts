import { describe, it, expect, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

const TEST_ADMIN_KEY = 'test-admin-key-that-is-at-least-32-chars-long!!';

vi.mock('../config/env.js', () => ({
  config: {
    adminApiKey: TEST_ADMIN_KEY,
    nodeEnv: 'test',
  },
}));

const { adminKeyPreHandler, timingSafeCompare } = await import('./admin-key-auth.js');

/**
 * Builds a minimal Fastify app with one GET /protected route guarded by
 * adminKeyPreHandler, mirroring the pattern used in routes/__tests__/admin.test.ts.
 */
async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.get('/protected', { preHandler: adminKeyPreHandler }, async (_request, reply) => {
    return reply.code(200).send({ ok: true });
  });

  await app.ready();
  return app;
}

describe('adminKeyPreHandler', () => {
  it('returns 403 when x-admin-key header is missing', async () => {
    const app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: 'Forbidden',
      code: 'INVALID_ADMIN_KEY',
      message: 'Valid X-Admin-Key header required',
    });

    await app.close();
  });

  it('returns 403 when x-admin-key header has the wrong value', async () => {
    const app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { 'x-admin-key': 'wrong-key-value' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe('INVALID_ADMIN_KEY');

    await app.close();
  });

  it('returns 403 when x-admin-key header is an empty string', async () => {
    const app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { 'x-admin-key': '' },
    });

    expect(response.statusCode).toBe(403);

    await app.close();
  });

  it('returns 200 when x-admin-key matches the configured key', async () => {
    const app = await buildApp();

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { 'x-admin-key': TEST_ADMIN_KEY },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true });

    await app.close();
  });
});

describe('timingSafeCompare', () => {
  it('returns true for equal strings', () => {
    expect(timingSafeCompare('hello', 'hello')).toBe(true);
  });

  it('returns false for strings that differ in content', () => {
    expect(timingSafeCompare('hello', 'world')).toBe(false);
  });

  it('returns false for strings that differ in length', () => {
    expect(timingSafeCompare('short', 'longer-string')).toBe(false);
  });

  it('returns false when one string is empty', () => {
    expect(timingSafeCompare('', 'nonempty')).toBe(false);
    expect(timingSafeCompare('nonempty', '')).toBe(false);
  });

  it('returns true for two empty strings', () => {
    expect(timingSafeCompare('', '')).toBe(true);
  });
});
