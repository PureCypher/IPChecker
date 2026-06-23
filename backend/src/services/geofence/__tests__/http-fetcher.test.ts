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

  it('aborts a stalled body read when the per-hop timeout fires', async () => {
    // The OLD test was tautological: its own setTimeout(..., 120) rejected the
    // read promise, so the test passed even if performFetch's per-hop timer
    // were deleted entirely.
    //
    // The REAL behaviour to test: performFetch creates an internal AbortController
    // per hop and passes controller.signal to fetch(). When fetchTimeoutMs elapses,
    // the timer fires controller.abort(), which raises the signal's 'abort' event.
    // The body reader must observe THAT signal — not any external timer — and reject,
    // causing performFetch to return an errorResult.
    //
    // How: capture the signal passed to fetch() (the per-hop controller.signal),
    // then make reader.read() return a promise that rejects only when THAT signal
    // fires 'abort'. No test-owned timer rejects the read.
    let capturedSignal!: AbortSignal;

    globalThis.fetch = vi.fn(async (_url: string, options?: RequestInit) => {
      capturedSignal = options!.signal as AbortSignal;

      const mockReader = {
        // read() stalls until the captured per-hop signal aborts.
        read: vi.fn(
          () =>
            new Promise<ReadableStreamReadResult<Uint8Array>>((_resolve, reject) => {
              capturedSignal.addEventListener('abort', () => reject(new Error('aborted by per-hop timer')), {
                once: true,
              });
            })
        ),
        cancel: vi.fn(async () => {}),
        releaseLock: vi.fn(),
      };

      return {
        status: 200,
        headers: new Headers(),
        body: { getReader: vi.fn(() => mockReader) },
      } as unknown as Response;
    }) as unknown as typeof fetch;

    const fetchTimeoutMs = 50;
    const before = Date.now();

    const result = await performFetch(
      'https://example.com/',
      new AbortController().signal,
      { ...baseConfig, fetchTimeoutMs },
      'us',
      noopAgent,
      before
    );

    const elapsed = Date.now() - before;

    // The per-hop timer (50ms) must have driven the abort and surfaced as an
    // error result. This assertion fails if the per-hop timer is removed,
    // because nothing else rejects the read promise.
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/body read failed/);
    // Sanity: resolved well within the 2s timeout, proving the timer fired.
    expect(elapsed).toBeLessThan(500);
  }, 2_000);
});
