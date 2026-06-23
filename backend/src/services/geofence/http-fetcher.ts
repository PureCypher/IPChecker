import { createHash } from 'node:crypto';
import type { FetchResult, RedirectHop } from './types.js';
import { detectTorBlock } from './tor-block-heuristic.js';

/**
 * HTTP fetch with redirect-chain capture, body cap, hashing, and Tor-block
 * heuristic detection. Used by TorFetcher (with a SOCKS-tunneling undici
 * Agent passed in `agent`).
 *
 * Note: there is intentionally no server-direct fetcher path here — emitting
 * from the cluster's egress IP would leak infrastructure to whatever URL
 * the user checks, and the consensus-based analyzer no longer needs a
 * baseline. If a direct fetcher is ever reintroduced it MUST include an
 * SSRF guard before reaching this function.
 */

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
    const onAbort = (): void => controller.abort();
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

    // Keep timeout active across body read — clear only after body is consumed.
    const status = response.status;
    const location = response.headers.get('location');

    if (status >= 300 && status < 400 && location) {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      redirectChain.push({ status, url: current, location });
      const next = new URL(location, current).toString();
      current = next;
      continue;
    }

    if (hop === cfg.maxRedirectHops && status >= 300 && status < 400) {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      return errorResult(region, `Exceeded ${cfg.maxRedirectHops} redirect hops`, start);
    }

    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    try {
      if (reader) {
        for (;;) {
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
    } catch (err) {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      return errorResult(region, `body read failed: ${(err as Error).message}`, start);
    }

    // Body consumed — safe to release the per-hop timeout.
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);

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
