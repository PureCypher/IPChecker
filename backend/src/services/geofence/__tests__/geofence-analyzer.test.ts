import { describe, it, expect } from 'vitest';
import { analyzeGeofence } from '../geofence-analyzer.js';
import type { FetchResult } from '../types.js';

function fr(overrides: Partial<FetchResult>): FetchResult {
  return {
    region: 'x',
    ok: true,
    status: 200,
    finalUrl: 'https://example.com/',
    redirectChain: [],
    headers: { 'content-type': 'text/html' },
    bodyHash: 'h-base',
    bodySnippet: '',
    bodyTruncated: false,
    ttfbMs: 100,
    torBlockHeuristic: false,
    error: null,
    ...overrides,
  };
}

describe('analyzeGeofence (consensus-based)', () => {
  it('returns not_geofenced when all eligible regions agree', () => {
    const v = analyzeGeofence([fr({ region: 'us' }), fr({ region: 'gb' }), fr({ region: 'de' })]);
    expect(v.verdict).toBe('not_geofenced');
    expect(v.divergencePerRegion).toEqual({ us: [], gb: [], de: [] });
  });

  it('flags geofenced when one region has a different final-URL host', () => {
    const v = analyzeGeofence([
      fr({ region: 'us' }),
      fr({ region: 'gb' }),
      fr({ region: 'de', finalUrl: 'https://blocked.example.de/' }),
    ]);
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.de).toContain('redirect');
    expect(v.divergencePerRegion.us).toEqual([]);
  });

  it('flags geofenced on status divergence', () => {
    const v = analyzeGeofence([
      fr({ region: 'us', status: 451 }),
      fr({ region: 'gb' }),
      fr({ region: 'de' }),
    ]);
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.us).toContain('status');
  });

  it('flags geofenced on body-hash divergence', () => {
    const v = analyzeGeofence([
      fr({ region: 'us' }),
      fr({ region: 'gb' }),
      fr({ region: 'de', bodyHash: 'h-different' }),
    ]);
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.de).toContain('content-hash');
  });

  it('flags geofenced when block-page text is detected on a region', () => {
    const v = analyzeGeofence([
      fr({ region: 'us' }),
      fr({ region: 'gb' }),
      fr({
        region: 'de',
        bodySnippet: 'This service is not available in your region',
        bodyHash: 'h-different',
      }),
    ]);
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.de).toContain('block-page');
  });

  it('excludes Tor-blocked regions from the verdict', () => {
    const v = analyzeGeofence([
      fr({ region: 'us' }),
      fr({ region: 'gb' }),
      fr({ region: 'de', status: 403, torBlockHeuristic: true, bodyHash: 'h-cf' }),
    ]);
    expect(v.verdict).toBe('not_geofenced');
    expect(v.torBlockedRegions).toContain('de');
    expect(v.divergencePerRegion.de).toEqual([]);
  });

  it('returns inconclusive when all regions are Tor-blocked', () => {
    const v = analyzeGeofence([
      fr({ region: 'us', torBlockHeuristic: true }),
      fr({ region: 'gb', torBlockHeuristic: true }),
    ]);
    expect(v.verdict).toBe('inconclusive');
    expect(v.reason).toMatch(/tor.block/i);
  });

  it('returns inconclusive when no regions were fetched', () => {
    const v = analyzeGeofence([]);
    expect(v.verdict).toBe('inconclusive');
  });

  it('returns inconclusive when fewer than two eligible regions remain', () => {
    const v = analyzeGeofence([
      fr({ region: 'us' }),
      fr({ region: 'gb', ok: false, status: null, finalUrl: null, bodyHash: null, error: 'timeout' }),
    ]);
    expect(v.verdict).toBe('inconclusive');
    expect(v.reason).toMatch(/consensus/i);
  });

  it('uses majority as the implicit baseline (4 vs 2)', () => {
    const v = analyzeGeofence([
      fr({ region: 'us' }),
      fr({ region: 'gb' }),
      fr({ region: 'de' }),
      fr({ region: 'fr' }),
      fr({ region: 'nl', bodyHash: 'h-other' }),
      fr({ region: 'jp', bodyHash: 'h-other' }),
    ]);
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.nl).toContain('content-hash');
    expect(v.divergencePerRegion.jp).toContain('content-hash');
    expect(v.divergencePerRegion.us).toEqual([]);
  });
});
