import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';
import type { FetchResult, RegionFetcher } from './types.js';
import { analyzeGeofence } from './geofence-analyzer.js';

export type GeofenceEvent =
  | { type: 'started'; data: { url: string; regions: string[] } }
  | { type: 'result'; data: GeofenceFetchResult }
  | { type: 'verdict'; data: GeofenceVerdict }
  | { type: 'done'; data: Record<string, never> }
  | { type: 'region_error'; data: { error: string } }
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

  async run(url: string, onEvent: EventHandler, externalSignal?: AbortSignal): Promise<void> {
    onEvent('started', { url, regions: this.cfg.regions.map((f) => f.region) });

    const controller = new AbortController();
    const overallTimer = setTimeout(() => controller.abort(), this.cfg.overallTimeoutMs);
    const onExternalAbort = (): void => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const results: FetchResult[] = [];
    let doneSent = false;

    try {
      const settled = await Promise.allSettled(
        this.cfg.regions.map(async (f) => {
          const result = await f.fetch(url, controller.signal);
          results.push(result);
          onEvent('result', result);
        })
      );

      for (const s of settled) {
        if (s.status === 'rejected') {
          onEvent('region_error', {
            error: s.reason instanceof Error ? s.reason.message : 'region failed',
          });
        }
      }

      const verdict = analyzeGeofence(results);
      onEvent('verdict', verdict);
    } catch (err) {
      onEvent('error', { error: err instanceof Error ? err.message : 'unknown error' });
    } finally {
      clearTimeout(overallTimer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
      if (!doneSent) {
        doneSent = true;
        onEvent('done', {});
      }
    }
  }
}
