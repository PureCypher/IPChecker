import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { geofenceRoutes } from '../geofence.js';
import { TorPool } from '../../services/geofence/tor-pool.js';
import type { RegionFetcher } from '../../services/geofence/types.js';

const okResult = (region: string) => ({
  region, ok: true, status: 200, finalUrl: 'https://example.com/',
  redirectChain: [], headers: {}, bodyHash: 'h', bodySnippet: '',
  bodyTruncated: false, ttfbMs: 1, torBlockHeuristic: false, error: null,
});

describe('geofence routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify();
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    (pool as unknown as { health: Map<string, boolean> }).health.set('us', true);

    const fakeDirect: RegionFetcher = {
      region: 'direct',
      fetch: async () => okResult('direct'),
    };
    const buildTorFetcher = (code: string): RegionFetcher => ({
      region: code,
      fetch: async () => okResult(code),
    });

    await app.register(geofenceRoutes, {
      prefix: '/api/v1',
      pool,
      direct: fakeDirect,
      buildTorFetcher,
      defaultRegions: ['us'],
      overallTimeoutMs: 5_000,
    });
  });

  afterAll(async () => { await app.close(); });

  it('GET /geofence/regions returns the healthy region list', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/geofence/regions' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { regions: Array<{ code: string; healthy: boolean }> };
    expect(body.regions[0].code).toBe('us');
    expect(body.regions[0].healthy).toBe(true);
  });

  it('POST /geofence/stream rejects invalid URLs', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/geofence/stream',
      payload: { url: 'not-a-url' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('POST /geofence/stream emits started → result × N → verdict → done', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/geofence/stream',
      payload: { url: 'https://example.com/' },
    });
    expect(res.statusCode).toBe(200);
    const events = res.body
      .split('\n\n')
      .filter((c) => c.startsWith('data: '))
      .map((c) => JSON.parse(c.slice(6)) as { event: string });
    const types = events.map((e) => e.event);
    expect(types[0]).toBe('started');
    expect(types).toContain('result');
    expect(types).toContain('verdict');
    expect(types[types.length - 1]).toBe('done');
  });
});
