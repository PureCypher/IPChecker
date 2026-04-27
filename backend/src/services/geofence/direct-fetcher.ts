import { createHash } from 'node:crypto';
import { promises as dns } from 'node:dns';
import type { FetchResult, RedirectHop, RegionFetcher } from './types.js';
import { detectTorBlock } from './tor-block-heuristic.js';

export interface DirectFetcherConfig {
  fetchTimeoutMs: number;
  bodyMaxBytes: number;
  maxRedirectHops: number;
  /** Override for unit tests; production uses node:dns. */
  dnsResolver?: (host: string) => Promise<string[]>;
}

const PRIVATE_IPV4_RANGES: Array<[number, number]> = [
  [ipToInt('10.0.0.0'),       ipToInt('10.255.255.255')],
  [ipToInt('172.16.0.0'),     ipToInt('172.31.255.255')],
  [ipToInt('192.168.0.0'),    ipToInt('192.168.255.255')],
  [ipToInt('127.0.0.0'),      ipToInt('127.255.255.255')],
  [ipToInt('169.254.0.0'),    ipToInt('169.254.255.255')],
  [ipToInt('0.0.0.0'),        ipToInt('0.255.255.255')],
  [ipToInt('224.0.0.0'),      ipToInt('239.255.255.255')], // multicast
  [ipToInt('100.64.0.0'),     ipToInt('100.127.255.255')], // CGNAT
];

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function isPrivateIPv4(ip: string): boolean {
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) return false;
  const n = ipToInt(ip);
  return PRIVATE_IPV4_RANGES.some(([a, b]) => n >= a && n <= b);
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  return (
    lower === '::1' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80') ||
    lower.startsWith('::ffff:') // IPv4-mapped — defer to caller
  );
}

export class DirectFetcher implements RegionFetcher {
  readonly region = 'direct';
  constructor(private readonly cfg: DirectFetcherConfig) {}

  async fetch(url: string, signal: AbortSignal): Promise<FetchResult> {
    const start = Date.now();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return errorResult(this.region, 'Invalid URL', start);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return errorResult(this.region, `Unsupported scheme ${parsed.protocol}`, start);
    }

    // SSRF guard — resolve and reject private/loopback/link-local.
    try {
      const addrs = await (this.cfg.dnsResolver?.(parsed.hostname) ?? defaultResolver(parsed.hostname));
      if (addrs.length === 0) return errorResult(this.region, 'DNS returned no addresses', start);
      for (const addr of addrs) {
        if (isPrivateIPv4(addr) || isPrivateIPv6(addr)) {
          return errorResult(this.region, `Refusing to connect to private address ${addr}`, start);
        }
      }
    } catch (err) {
      return errorResult(this.region, `DNS resolution failed: ${(err as Error).message}`, start);
    }

    return performFetch(url, signal, this.cfg, this.region, undefined, start);
  }
}

async function defaultResolver(host: string): Promise<string[]> {
  const [v4, v6] = await Promise.all([
    dns.resolve4(host).catch(() => []),
    dns.resolve6(host).catch(() => []),
  ]);
  return [...v4, ...v6];
}

export async function performFetch(
  url: string,
  signal: AbortSignal,
  cfg: { fetchTimeoutMs: number; bodyMaxBytes: number; maxRedirectHops: number },
  region: string,
  agent: unknown | undefined,
  start: number
): Promise<FetchResult> {
  const redirectChain: RedirectHop[] = [];
  let current = url;

  for (let hop = 0; hop <= cfg.maxRedirectHops; hop++) {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), cfg.fetchTimeoutMs);

    let response: Response;
    try {
      response = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent':
            'IPChecker-Geofence/1.0 (+security-research; opt-in by operator)',
          accept: '*/*',
        },
        ...(agent ? ({ dispatcher: agent } as Record<string, unknown>) : {}),
      });
    } catch (err) {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      return errorResult(region, `fetch failed: ${(err as Error).message}`, start);
    }
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);

    const status = response.status;
    const location = response.headers.get('location');

    if (status >= 300 && status < 400 && location) {
      redirectChain.push({ status, url: current, location });
      const next = new URL(location, current).toString();
      current = next;
      continue;
    }

    if (hop === cfg.maxRedirectHops && status >= 300 && status < 400) {
      return errorResult(region, `Exceeded ${cfg.maxRedirectHops} redirect hops`, start);
    }

    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    if (reader) {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        if (total + value.length > cfg.bodyMaxBytes) {
          chunks.push(value.subarray(0, cfg.bodyMaxBytes - total));
          total = cfg.bodyMaxBytes;
          truncated = true;
          try { await reader.cancel(); } catch { /* ignore */ }
          break;
        }
        chunks.push(value);
        total += value.length;
      }
    }
    const body = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const bodyText = body.toString('utf8');
    const bodyHash = createHash('sha256').update(body).digest('hex');
    const headers: Record<string, string> = {};
    response.headers.forEach((v, k) => { headers[k] = v; });

    return {
      region,
      ok: true,
      status,
      finalUrl: current,
      redirectChain,
      headers,
      bodyHash,
      bodySnippet: bodyText.slice(0, 1024),
      bodyTruncated: truncated,
      ttfbMs: Date.now() - start,
      torBlockHeuristic: detectTorBlock(status, headers, bodyText),
      error: null,
    };
  }

  return errorResult(region, `Exceeded ${cfg.maxRedirectHops} redirect hops`, start);
}

function errorResult(region: string, message: string, start: number): FetchResult {
  return {
    region,
    ok: false,
    status: null,
    finalUrl: null,
    redirectChain: [],
    headers: null,
    bodyHash: null,
    bodySnippet: null,
    bodyTruncated: false,
    ttfbMs: Date.now() - start,
    torBlockHeuristic: false,
    error: message,
  };
}
