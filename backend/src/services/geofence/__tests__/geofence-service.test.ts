import { describe, it, expect, vi } from 'vitest';
import { GeofenceService } from '../geofence-service.js';
import type { FetchResult, RegionFetcher } from '../types.js';

function fakeFetcher(region: string, result: Partial<FetchResult>): RegionFetcher {
  return {
    region,
    fetch: vi.fn(async () => ({
      region,
      ok: true,
      status: 200,
      finalUrl: 'https://example.com/',
      redirectChain: [],
      headers: {},
      bodyHash: 'h',
      bodySnippet: '',
      bodyTruncated: false,
      ttfbMs: 1,
      torBlockHeuristic: false,
      error: null,
      ...result,
    })),
  };
}

describe('GeofenceService', () => {
  it('emits a result event per region and a final verdict', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const svc = new GeofenceService({
      regions: [
        fakeFetcher('us', {}),
        fakeFetcher('gb', {}),
        fakeFetcher('de', { bodyHash: 'h-different' }),
      ],
      overallTimeoutMs: 5_000,
    });
    await svc.run('https://example.com/', (type, data) => events.push({ type, data }));
    const types = events.map((e) => e.type);
    expect(types[0]).toBe('started');
    expect(types.filter((t) => t === 'result').length).toBe(3);
    expect(types).toContain('verdict');
    expect(types[types.length - 1]).toBe('done');
    const verdictEvent = events.find((e) => e.type === 'verdict');
    expect((verdictEvent!.data as { verdict: string }).verdict).toBe('geofenced');
  });

  it('emits inconclusive when no regions are configured', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const svc = new GeofenceService({ regions: [], overallTimeoutMs: 5_000 });
    await svc.run('https://example.com/', (type, data) => events.push({ type, data }));
    const verdict = events.find((e) => e.type === 'verdict');
    expect((verdict!.data as { verdict: string }).verdict).toBe('inconclusive');
  });

  it('does not include "direct" in the started event regions list', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const svc = new GeofenceService({
      regions: [fakeFetcher('us', {}), fakeFetcher('gb', {})],
      overallTimeoutMs: 5_000,
    });
    await svc.run('https://example.com/', (type, data) => events.push({ type, data }));
    const started = events.find((e) => e.type === 'started');
    const regions = (started!.data as { regions: string[] }).regions;
    expect(regions).toEqual(['us', 'gb']);
    expect(regions).not.toContain('direct');
  });

  it('emits verdict and done even when one region fetch throws', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const good = fakeFetcher('us', {});
    const bad: RegionFetcher = {
      region: 'eu',
      fetch: vi.fn(async () => { throw new Error('region down'); }),
    };
    const svc = new GeofenceService({ regions: [good, bad], overallTimeoutMs: 1_000 });
    await svc.run('https://example.com/', (type, data) => events.push({ type, data }));
    const types = events.map((e) => e.type);
    expect(types).toContain('verdict');
    expect(types).toContain('done');
  });

  it('always emits done exactly once even when all regions fail', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const bad1: RegionFetcher = { region: 'us', fetch: vi.fn(async () => { throw new Error('us down'); }) };
    const bad2: RegionFetcher = { region: 'eu', fetch: vi.fn(async () => { throw new Error('eu down'); }) };
    const svc = new GeofenceService({ regions: [bad1, bad2], overallTimeoutMs: 1_000 });
    await svc.run('https://example.com/', (type, data) => events.push({ type, data }));
    const doneEvents = events.filter((e) => e.type === 'done');
    expect(doneEvents).toHaveLength(1);
  });

  it('accepts an external AbortSignal and aborts when the signal fires', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const abortController = new AbortController();
    const hanging: RegionFetcher = {
      region: 'us',
      fetch: (_url, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    };
    const svc = new GeofenceService({ regions: [hanging], overallTimeoutMs: 10_000 });
    const runPromise = svc.run('https://example.com/', (type, data) => events.push({ type, data }), abortController.signal);
    abortController.abort();
    await runPromise;
    const types = events.map((e) => e.type);
    expect(types).toContain('done');
  });
});
