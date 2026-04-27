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

describe('analyzeGeofence', () => {
  it('returns not_geofenced when all regions match the baseline', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({ region: 'us' }), fr({ region: 'gb' })]
    );
    expect(v.verdict).toBe('not_geofenced');
    expect(v.divergencePerRegion).toEqual({ us: [], gb: [] });
  });

  it('flags geofenced when a region has a different final-URL host', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us' }),
        fr({ region: 'de', finalUrl: 'https://blocked.example.de/' }),
      ]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.de).toContain('redirect');
  });

  it('flags geofenced on status divergence', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({ region: 'us', status: 451 })]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.us).toContain('status');
  });

  it('flags geofenced on body-hash divergence (non-Tor-blocked)', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({ region: 'us', bodyHash: 'h-different' })]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.us).toContain('content-hash');
  });

  it('flags geofenced when block-page text is detected', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({
        region: 'us',
        bodySnippet: 'This service is not available in your region',
        bodyHash: 'h-base',
      })]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.us).toContain('block-page');
  });

  it('excludes Tor-blocked regions from the verdict', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us' }),
        fr({ region: 'gb', status: 403, torBlockHeuristic: true, bodyHash: 'h-cf' }),
      ]
    );
    expect(v.verdict).toBe('not_geofenced');
    expect(v.torBlockedRegions).toContain('gb');
  });

  it('returns inconclusive when all non-baseline regions are Tor-blocked', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us', torBlockHeuristic: true }),
        fr({ region: 'gb', torBlockHeuristic: true }),
      ]
    );
    expect(v.verdict).toBe('inconclusive');
  });

  it('returns inconclusive when no regions were fetched', () => {
    const v = analyzeGeofence(fr({ region: 'direct' }), []);
    expect(v.verdict).toBe('inconclusive');
  });

  it('treats fetch errors as inconclusive evidence (not divergent)', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us' }),
        fr({ region: 'gb', ok: false, status: null, finalUrl: null, bodyHash: null, error: 'timeout' }),
      ]
    );
    expect(v.verdict).toBe('not_geofenced');
    expect(v.divergencePerRegion.gb).toEqual([]);
  });
});
