import type {
  GeofenceDivergenceSignal,
  GeofenceVerdict,
} from '@ipintel/shared';
import type { FetchResult } from './types.js';

const BLOCK_PHRASES = [
  /not available in your (country|region|location)/i,
  /this content is not available in/i,
  /due to (legal|copyright) restrictions in your country/i,
  /blocked in your region/i,
  /this video is not available/i,
  /restricted in your country/i,
];

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try { return new URL(url).host; } catch { return null; }
}

function divergence(
  baseline: FetchResult,
  region: FetchResult
): GeofenceDivergenceSignal[] {
  if (!region.ok) return [];
  const out: GeofenceDivergenceSignal[] = [];

  if (region.status === 451) out.push('status');
  else if (baseline.status !== null && region.status !== baseline.status) out.push('status');

  const baseHost = hostOf(baseline.finalUrl);
  const regHost = hostOf(region.finalUrl);
  if (baseHost && regHost && baseHost !== regHost) out.push('redirect');

  if (
    baseline.bodyHash &&
    region.bodyHash &&
    baseline.bodyHash !== region.bodyHash &&
    !out.includes('redirect')
  ) {
    out.push('content-hash');
  }

  const snippet = region.bodySnippet ?? '';
  if (BLOCK_PHRASES.some((re) => re.test(snippet)) && !out.includes('block-page')) {
    out.push('block-page');
  }

  return out;
}

export function analyzeGeofence(
  baseline: FetchResult,
  regions: FetchResult[]
): GeofenceVerdict {
  const divergencePerRegion: Record<string, GeofenceDivergenceSignal[]> = {};
  const torBlocked: string[] = [];

  for (const r of regions) {
    if (r.torBlockHeuristic) {
      torBlocked.push(r.region);
      divergencePerRegion[r.region] = [];
      continue;
    }
    divergencePerRegion[r.region] = divergence(baseline, r);
  }

  if (regions.length === 0) {
    return {
      verdict: 'inconclusive',
      reason: 'No regions were fetched.',
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  const nonTorRegions = regions.filter((r) => !r.torBlockHeuristic);
  if (nonTorRegions.length === 0) {
    return {
      verdict: 'inconclusive',
      reason: 'All regions returned Tor-block challenges; cannot distinguish geo-blocks.',
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  const divergentRegions = nonTorRegions.filter(
    (r) => (divergencePerRegion[r.region] ?? []).length > 0
  );
  if (divergentRegions.length > 0) {
    const reasonParts = divergentRegions.map(
      (r) => `${r.region}: ${(divergencePerRegion[r.region] ?? []).join(',')}`
    );
    return {
      verdict: 'geofenced',
      reason: `Divergent regions — ${reasonParts.join('; ')}`,
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  return {
    verdict: 'not_geofenced',
    reason: 'All non-Tor-blocked regions match the baseline.',
    divergencePerRegion,
    torBlockedRegions: torBlocked,
  };
}
