import { describe, it, expect, vi, afterEach } from 'vitest';
import { TorFetcher } from '../tor-fetcher.js';

afterEach(() => vi.restoreAllMocks());

describe('TorFetcher', () => {
  it('reports its region code', () => {
    const f = new TorFetcher('us', { host: 'tor-us', port: 9050 }, {
      fetchTimeoutMs: 5_000, bodyMaxBytes: 1024, maxRedirectHops: 3,
    });
    expect(f.region).toBe('us');
  });

  it('returns an error result when fetch throws', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('socks failure'); }) as unknown as typeof fetch;
    const f = new TorFetcher('us', { host: 'tor-us', port: 9050 }, {
      fetchTimeoutMs: 5_000, bodyMaxBytes: 1024, maxRedirectHops: 3,
    });
    const result = await f.fetch('https://example.com/', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/socks failure/);
    expect(result.region).toBe('us');
  });

  it('returns ok=true when fetch resolves successfully', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response('hello', { status: 200 })
    ) as unknown as typeof fetch;
    const f = new TorFetcher('de', { host: 'tor-de', port: 9050 }, {
      fetchTimeoutMs: 5_000, bodyMaxBytes: 1024, maxRedirectHops: 3,
    });
    const result = await f.fetch('https://example.com/', new AbortController().signal);
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.region).toBe('de');
  });
});
