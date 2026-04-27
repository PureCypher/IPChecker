import { SocksProxyAgent } from 'socks-proxy-agent';
import { performFetch } from './direct-fetcher.js';
import type { FetchResult, RegionFetcher, SocksTarget } from './types.js';

export interface TorFetcherConfig {
  fetchTimeoutMs: number;
  bodyMaxBytes: number;
  maxRedirectHops: number;
}

/**
 * Fetches a URL via a single country-pinned Tor SOCKS5 proxy.
 * SSRF protection is unnecessary here because Tor exits cannot reach
 * our internal infrastructure.
 */
export class TorFetcher implements RegionFetcher {
  private readonly agent: SocksProxyAgent;

  constructor(
    public readonly region: string,
    target: SocksTarget,
    private readonly cfg: TorFetcherConfig
  ) {
    this.agent = new SocksProxyAgent(`socks5h://${target.host}:${target.port}`);
  }

  async fetch(url: string, signal: AbortSignal): Promise<FetchResult> {
    return performFetch(url, signal, this.cfg, this.region, this.agent, Date.now());
  }
}
