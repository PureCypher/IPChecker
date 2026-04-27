import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DirectFetcher } from '../direct-fetcher.js';

const baseConfig = {
  fetchTimeoutMs: 5_000,
  bodyMaxBytes: 64_000,
  maxRedirectHops: 10,
};

describe('DirectFetcher', () => {
  let realFetch: typeof globalThis.fetch;

  beforeEach(() => {
    realFetch = globalThis.fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('rejects non-http(s) schemes', async () => {
    const f = new DirectFetcher(baseConfig);
    const result = await f.fetch('file:///etc/passwd', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/scheme/i);
  });

  it('rejects URLs whose host resolves to RFC1918', async () => {
    const f = new DirectFetcher({ ...baseConfig, dnsResolver: async () => ['10.0.0.5'] });
    const result = await f.fetch('http://internal.example/', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/private/i);
  });

  it('captures redirect chain and final URL', async () => {
    const responses = [
      new Response(null, { status: 302, headers: { location: 'https://example.com/b' } }),
      new Response(null, { status: 302, headers: { location: 'https://example.com/c' } }),
      new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } }),
    ];
    let i = 0;
    globalThis.fetch = vi.fn(async () => responses[i++]) as unknown as typeof fetch;

    const f = new DirectFetcher({ ...baseConfig, dnsResolver: async () => ['93.184.216.34'] });
    const result = await f.fetch('https://example.com/a', new AbortController().signal);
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

    const f = new DirectFetcher({
      ...baseConfig,
      maxRedirectHops: 3,
      dnsResolver: async () => ['93.184.216.34'],
    });
    const result = await f.fetch('https://example.com/0', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/redirect/i);
  });

  it('truncates the response body and sets bodyTruncated', async () => {
    const big = 'a'.repeat(70_000);
    globalThis.fetch = vi.fn(async () => new Response(big, { status: 200 })) as unknown as typeof fetch;
    const f = new DirectFetcher({
      ...baseConfig,
      bodyMaxBytes: 10,
      dnsResolver: async () => ['93.184.216.34'],
    });
    const result = await f.fetch('https://example.com/', new AbortController().signal);
    expect(result.ok).toBe(true);
    expect(result.bodyTruncated).toBe(true);
  });
});
