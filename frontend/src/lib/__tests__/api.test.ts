import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApiClient, ApiError } from '../api';

describe('ApiClient.reverseDnsBatch — abort vs timeout', () => {
  let client: ApiClient;

  beforeEach(() => {
    client = new ApiClient();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('propagates a user-cancel as AbortError, not a TIMEOUT ApiError', async () => {
    const externalController = new AbortController();

    // Mock global fetch: reject with AbortError when the composed signal aborts.
    // jsdom DOMException is not instanceof the global Error, so we use a plain Error
    // with name 'AbortError' — same shape fetch uses in browsers and Node.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          const sig = init.signal;
          const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
          if (sig?.aborted) {
            reject(abortErr);
            return;
          }
          sig?.addEventListener('abort', () => reject(abortErr));
        });
      })
    );

    const promise = client.reverseDnsBatch(['1.1.1.1'], externalController.signal);
    externalController.abort();

    const error = await promise.catch((e: unknown) => e);

    // Must propagate as AbortError, NOT wrapped as a TIMEOUT ApiError.
    expect((error as Error).name).toBe('AbortError');
    expect(error).not.toBeInstanceOf(ApiError);
  });

  it('wraps an internal timeout as a TIMEOUT ApiError', async () => {
    vi.useFakeTimers();

    // Mock global fetch: hangs until the internal timeout fires.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          const sig = init.signal;
          const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
          sig?.addEventListener('abort', () => reject(abortErr));
        });
      })
    );

    // No external signal — only the internal 60s LOOKUP_TIMEOUT_MS fires.
    // Attach the catch handler BEFORE advancing timers so the rejection is
    // handled synchronously and never surfaces as an unhandled rejection.
    const errorPromise = client
      .reverseDnsBatch(['1.1.1.1'])
      .catch((e: unknown) => e);

    // Advance past LOOKUP_TIMEOUT_MS (60 000 ms).
    await vi.advanceTimersByTimeAsync(61000);

    const error = await errorPromise;

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('TIMEOUT');
    expect((error as ApiError).status).toBe(408);
  });
});
