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
  regions: RegionFetcher[];
  overallTimeoutMs: number;
}

/**
 * Orchestrates a geofence check across N Tor-egressed regions.
 *
 * No server-direct fetch is performed: emitting from the cluster's
 * own egress IP would leak infrastructure to whatever URL the user
 * checks. Verdict is consensus-based across the Tor regions.
 */
export class GeofenceService {
  constructor(private readonly cfg: GeofenceServiceConfig) {}

  async run(url: string, onEvent: EventHandler): Promise<void> {
    onEvent('started', { url, regions: this.cfg.regions.map((f) => f.region) });

    const controller = new AbortController();
    const overallTimer = setTimeout(() => controller.abort(), this.cfg.overallTimeoutMs);

    const results: FetchResult[] = [];

    try {
      await Promise.all(
        this.cfg.regions.map(async (f) => {
          const result = await f.fetch(url, controller.signal);
          results.push(result);
          onEvent('result', result);
        })
      );

      const verdict = analyzeGeofence(results);
      onEvent('verdict', verdict);
      onEvent('done', {});
    } catch (err) {
      onEvent('error', { error: err instanceof Error ? err.message : 'unknown error' });
    } finally {
      clearTimeout(overallTimer);
    }
  }
}
