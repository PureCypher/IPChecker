import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';
import type { FetchResult, RegionFetcher } from './types.js';
import { analyzeGeofence } from './geofence-analyzer.js';

export type GeofenceEvent =
  | { type: 'started'; data: { url: string; regions: string[] } }
  | { type: 'result'; data: GeofenceFetchResult }
  | { type: 'verdict'; data: GeofenceVerdict }
  | { type: 'done'; data: Record<string, never> }
  | { type: 'error'; data: { error: string } };

export type EventHandler = (type: GeofenceEvent['type'], data: GeofenceEvent['data']) => void;

export interface GeofenceServiceConfig {
  direct: RegionFetcher;
  regions: RegionFetcher[];
  overallTimeoutMs: number;
}

export class GeofenceService {
  constructor(private readonly cfg: GeofenceServiceConfig) {}

  async run(url: string, onEvent: EventHandler): Promise<void> {
    const allFetchers = [this.cfg.direct, ...this.cfg.regions];
    onEvent('started', { url, regions: allFetchers.map((f) => f.region) });

    const controller = new AbortController();
    const overallTimer = setTimeout(() => controller.abort(), this.cfg.overallTimeoutMs);

    const results: FetchResult[] = [];
    let baseline: FetchResult | null = null;

    try {
      await Promise.all(
        allFetchers.map(async (f) => {
          const result = await f.fetch(url, controller.signal);
          results.push(result);
          if (f.region === this.cfg.direct.region) {
            baseline = result;
          }
          onEvent('result', result);
        })
      );

      const baselineResult: FetchResult = baseline ?? {
        region: this.cfg.direct.region,
        ok: false,
        status: null,
        finalUrl: null,
        redirectChain: [],
        headers: null,
        bodyHash: null,
        bodySnippet: null,
        bodyTruncated: false,
        ttfbMs: null,
        torBlockHeuristic: false,
        error: 'baseline missing',
      };
      const regionResults = results.filter((r) => r.region !== this.cfg.direct.region);
      const verdict = analyzeGeofence(baselineResult, regionResults);
      onEvent('verdict', verdict);
      onEvent('done', {});
    } catch (err) {
      onEvent('error', { error: err instanceof Error ? err.message : 'unknown error' });
    } finally {
      clearTimeout(overallTimer);
    }
  }
}
