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

interface ResponseSignature {
  host: string | null;
  status: number | null;
  bodyHash: string | null;
}

function signatureOf(r: FetchResult): ResponseSignature {
  return {
    host: hostOf(r.finalUrl),
    status: r.status,
    bodyHash: r.bodyHash,
  };
}

function signatureKey(s: ResponseSignature): string {
  return `${s.host ?? '∅'}|${s.status ?? '∅'}|${s.bodyHash ?? '∅'}`;
}

/**
 * Pick the largest group's signature as the implicit baseline.
 * On a tie at the top, picks deterministically by sorted key.
 */
function pickConsensus(eligible: FetchResult[]): ResponseSignature {
  const counts = new Map<string, { sig: ResponseSignature; count: number }>();
  for (const r of eligible) {
    const sig = signatureOf(r);
    const key = signatureKey(sig);
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { sig, count: 1 });
  }
  const sorted = [...counts.entries()].sort((a, b) => {
    if (b[1].count !== a[1].count) return b[1].count - a[1].count;
    return a[0].localeCompare(b[0]);
  });
  return sorted[0]![1].sig;
}

function divergenceVs(
  consensus: ResponseSignature,
  region: FetchResult
): GeofenceDivergenceSignal[] {
  if (!region.ok) return [];
  const out: GeofenceDivergenceSignal[] = [];

  if (region.status === 451) out.push('status');
  else if (consensus.status !== null && region.status !== consensus.status) out.push('status');

  const regHost = hostOf(region.finalUrl);
  if (consensus.host && regHost && consensus.host !== regHost) out.push('redirect');

  if (
    consensus.bodyHash &&
    region.bodyHash &&
    consensus.bodyHash !== region.bodyHash &&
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

/**
 * Analyze geofence behaviour across N regions.
 *
 * No server-direct baseline is used (avoids leaking server egress IP to
 * the target). Instead the majority response signature across regions
 * acts as the implicit baseline and any region whose signature differs
 * is flagged as divergent.
 *
 * Verdict rules:
 *  - 0 regions fetched, or all Tor-blocked → inconclusive
 *  - Fewer than 2 eligible regions (Tor-block-free, ok=true) → inconclusive
 *  - All eligible regions share the same signature → not_geofenced
 *  - Otherwise → geofenced; per-region divergence vs the majority signature
 */
export function analyzeGeofence(regions: FetchResult[]): GeofenceVerdict {
  const divergencePerRegion: Record<string, GeofenceDivergenceSignal[]> = {};
  const torBlocked: string[] = [];

  for (const r of regions) {
    divergencePerRegion[r.region] = [];
    if (r.torBlockHeuristic) {
      torBlocked.push(r.region);
    }
  }

  if (regions.length === 0) {
    return {
      verdict: 'inconclusive',
      reason: 'No regions were fetched.',
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  const eligible = regions.filter((r) => !r.torBlockHeuristic && r.ok);

  if (eligible.length === 0) {
    return {
      verdict: 'inconclusive',
      reason:
        torBlocked.length === regions.length
          ? 'All regions returned Tor-block challenges; cannot distinguish geo-blocks.'
          : 'No regions returned a usable response.',
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  if (eligible.length < 2) {
    return {
      verdict: 'inconclusive',
      reason: 'Fewer than two regions returned a usable response; cannot establish consensus.',
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  const consensus = pickConsensus(eligible);

  for (const r of eligible) {
    divergencePerRegion[r.region] = divergenceVs(consensus, r);
  }

  const divergentRegions = eligible.filter(
    (r) => (divergencePerRegion[r.region] ?? []).length > 0
  );

  if (divergentRegions.length === 0) {
    return {
      verdict: 'not_geofenced',
      reason: `All ${eligible.length} eligible regions returned the same response.`,
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  const reasonParts = divergentRegions.map(
    (r) => `${r.region}: ${(divergencePerRegion[r.region] ?? []).join(',')}`
  );
  return {
    verdict: 'geofenced',
    reason: `Divergent regions vs majority — ${reasonParts.join('; ')}`,
    divergencePerRegion,
    torBlockedRegions: torBlocked,
  };
}
