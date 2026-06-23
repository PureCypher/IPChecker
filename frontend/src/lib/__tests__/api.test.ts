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

// ---------------------------------------------------------------------------
// ApiError consistency — health / stats endpoints (#41)
// ---------------------------------------------------------------------------

function makeFetchStub(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: false,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response);
}

describe('ApiClient — non-ok responses throw ApiError (#41)', () => {
  let client: ApiClient;

  beforeEach(() => {
    client = new ApiClient();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getSystemHealth', () => {
    it('throws ApiError with status when response is not ok (ErrorResponse body)', async () => {
      vi.stubGlobal(
        'fetch',
        makeFetchStub(503, { error: 'Service unavailable', code: 'SERVICE_UNAVAILABLE' })
      );

      const error = await client.getSystemHealth().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(503);
      expect((error as ApiError).code).toBe('SERVICE_UNAVAILABLE');
      expect((error as ApiError).message).toBe('Service unavailable');
    });

    it('throws ApiError with HTTP_ERROR code when body has no error field', async () => {
      vi.stubGlobal('fetch', makeFetchStub(500, { unexpected: 'payload' }));

      const error = await client.getSystemHealth().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(500);
      expect((error as ApiError).code).toBe('HTTP_ERROR');
    });

    it('throws ApiError with HTTP_ERROR code when body is not JSON', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 502,
          json: () => Promise.reject(new SyntaxError('Unexpected token')),
        } as unknown as Response)
      );

      const error = await client.getSystemHealth().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(502);
      expect((error as ApiError).code).toBe('HTTP_ERROR');
    });
  });

  describe('getProvidersHealth', () => {
    it('throws ApiError carrying the response status on non-ok', async () => {
      vi.stubGlobal(
        'fetch',
        makeFetchStub(404, { error: 'Not found', code: 'NOT_FOUND' })
      );

      const error = await client.getProvidersHealth().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(404);
      expect((error as ApiError).code).toBe('NOT_FOUND');
    });
  });

  describe('getProviderStats', () => {
    it('throws ApiError carrying the response status on non-ok', async () => {
      vi.stubGlobal(
        'fetch',
        makeFetchStub(401, { error: 'Unauthorized', code: 'UNAUTHORIZED' })
      );

      const error = await client.getProviderStats().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(401);
      expect((error as ApiError).code).toBe('UNAUTHORIZED');
    });
  });

  describe('getActivityStats', () => {
    it('throws ApiError on non-ok response', async () => {
      vi.stubGlobal('fetch', makeFetchStub(500, { error: 'Internal error', code: 'INTERNAL' }));

      const error = await client.getActivityStats().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(500);
    });
  });

  describe('getThreatDistribution', () => {
    it('throws ApiError on non-ok response', async () => {
      vi.stubGlobal('fetch', makeFetchStub(503, { error: 'Unavailable', code: 'UNAVAILABLE' }));

      const error = await client.getThreatDistribution().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(503);
    });
  });
});
