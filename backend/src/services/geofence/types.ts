import type {
  GeofenceFetchResult,
  GeofenceRedirectHop,
  GeofenceVerdict,
} from '@ipintel/shared';

export type FetchResult = GeofenceFetchResult;
export type RedirectHop = GeofenceRedirectHop;
export type Verdict = GeofenceVerdict;

export interface RegionDescriptor {
  code: string;     // ISO-3166-1 alpha-2, lowercase
  name: string;     // human-readable
  healthy: boolean;
}

export interface SocksTarget {
  host: string;
  port: number;
}

/**
 * Fetcher abstraction so the orchestrator does not care whether a result
 * came from a direct or Tor fetcher.
 */
export interface RegionFetcher {
  /** Region code, e.g. "direct" for the baseline, "us" / "gb" / ... for Tor. */
  region: string;
  fetch(url: string, signal: AbortSignal): Promise<FetchResult>;
}
