import { Agent } from 'undici';
import { SocksClient } from 'socks';
import { connect as tlsConnect } from 'node:tls';
import { performFetch } from './direct-fetcher.js';
import type { FetchResult, RegionFetcher, SocksTarget } from './types.js';

export interface TorFetcherConfig {
  fetchTimeoutMs: number;
  bodyMaxBytes: number;
  maxRedirectHops: number;
}

/**
 * Build an undici Dispatcher whose `connect` callback tunnels through a
 * SOCKS5 proxy. The `dispatcher` field on undici's fetch requires a
 * `Dispatcher` instance — `socks-proxy-agent` returns an `http.Agent`,
 * which undici rejects, so we wire up the SOCKS handshake ourselves.
 */
function buildSocksDispatcher(host: string, port: number): Agent {
  return new Agent({
    connect: async (options, callback) => {
      try {
        // undici's connect options expose host via `host` (legacy) or `hostname`
        const targetHost =
          (options as { hostname?: string; host?: string }).hostname ??
          (options as { host?: string }).host ??
          '';
        const isHttps = options.protocol === 'https:';
        const targetPort =
          Number((options as { port?: string | number }).port) ||
          (isHttps ? 443 : 80);

        const { socket } = await SocksClient.createConnection({
          proxy: { host, port, type: 5 },
          command: 'connect',
          destination: { host: targetHost, port: targetPort },
        });

        if (isHttps) {
          const tlsSocket = tlsConnect({
            socket,
            servername: targetHost,
            ALPNProtocols: ['http/1.1'],
          });
          tlsSocket.once('secureConnect', () => callback(null, tlsSocket));
          tlsSocket.once('error', (err) => callback(err, null));
        } else {
          callback(null, socket);
        }
      } catch (err) {
        callback(err as Error, null);
      }
    },
  });
}

/**
 * Fetches a URL via a single country-pinned Tor SOCKS5 proxy.
 * SSRF protection is unnecessary here because Tor exits cannot reach
 * our internal infrastructure.
 */
export class TorFetcher implements RegionFetcher {
  private readonly agent: Agent;

  constructor(
    public readonly region: string,
    target: SocksTarget,
    private readonly cfg: TorFetcherConfig
  ) {
    this.agent = buildSocksDispatcher(target.host, target.port);
  }

  async fetch(url: string, signal: AbortSignal): Promise<FetchResult> {
    return performFetch(url, signal, this.cfg, this.region, this.agent, Date.now());
  }
}
