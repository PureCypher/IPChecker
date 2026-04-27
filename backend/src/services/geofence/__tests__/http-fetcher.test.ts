import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { performFetch } from '../http-fetcher.js';

const baseConfig = {
  fetchTimeoutMs: 5_000,
  bodyMaxBytes: 64_000,
  maxRedirectHops: 10,
};

const noopAgent = undefined;

function call(url: string, cfg = baseConfig) {
  return performFetch(url, new AbortController().signal, cfg, 'us', noopAgent, Date.now());
}

describe('performFetch', () => {
  let realFetch: typeof globalThis.fetch;

  beforeEach(() => {
    realFetch = globalThis.fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('captures redirect chain and final URL', async () => {
    const responses = [
      new Response(null, { status: 302, headers: { location: 'https://example.com/b' } }),
      new Response(null, { status: 302, headers: { location: 'https://example.com/c' } }),
      new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } }),
    ];
    let i = 0;
    globalThis.fetch = vi.fn(async () => responses[i++]) as unknown as typeof fetch;

    const result = await call('https://example.com/a');
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.finalUrl).toBe('https://example.com/c');
    expect(result.redirectChain.map((h) => h.url)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
    ]);
    expect(result.bodyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.bodySnippet).toContain('hello');
  });

  it('stops after maxRedirectHops', async () => {
    let i = 0;
    globalThis.fetch = vi.fn(async () =>
      new Response(null, { status: 302, headers: { location: `https://example.com/${++i}` } })
    ) as unknown as typeof fetch;

    const result = await call('https://example.com/0', { ...baseConfig, maxRedirectHops: 3 });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/redirect/i);
  });

  it('truncates the response body and sets bodyTruncated', async () => {
    const big = 'a'.repeat(70_000);
    globalThis.fetch = vi.fn(async () => new Response(big, { status: 200 })) as unknown as typeof fetch;
    const result = await call('https://example.com/', { ...baseConfig, bodyMaxBytes: 10 });
    expect(result.ok).toBe(true);
    expect(result.bodyTruncated).toBe(true);
  });

  it('returns an error result when fetch throws', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('network down'); }) as unknown as typeof fetch;
    const result = await call('https://example.com/');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/network down/);
  });
});
