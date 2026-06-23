import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AbuseChProvider } from '../abusesch.js';
import type { ProviderConfig } from '@ipintel/shared';

// Minimal config for constructing the provider
const config: ProviderConfig = {
  name: 'abusesch',
  enabled: true,
  timeoutMs: 5000,
  trustRank: 7,
};

type PerformLookup = (ip: string, signal: AbortSignal) => Promise<unknown>;

function makeProvider() {
  return new AbuseChProvider(config);
}

function callPerformLookup(provider: AbuseChProvider, ip: string) {
  return (provider as unknown as { performLookup: PerformLookup }).performLookup(
    ip,
    new AbortController().signal
  );
}

function mockFetch(provider: AbuseChProvider, impl: () => Promise<Response>) {
  return vi.spyOn(
    provider as unknown as { fetchWithTimeout: () => Promise<Response> },
    'fetchWithTimeout'
  ).mockImplementation(impl);
}

function okJson(data: unknown): Promise<Response> {
  return Promise.resolve({
    ok: true,
    json: () => Promise.resolve(data),
  } as Response);
}

function failFetch(): Promise<Response> {
  return Promise.reject(new Error('network error'));
}

describe('AbuseChProvider.performLookup', () => {
  let provider: AbuseChProvider;

  beforeEach(() => {
    provider = makeProvider();
  });

  it('throws when all three feeds fail (outage != clean)', async () => {
    mockFetch(provider, failFetch);

    await expect(callPerformLookup(provider, '8.8.8.8')).rejects.toThrow(
      /abuse\.ch: all feeds failed/
    );
  });

  it('throws when all three feeds return non-ok responses', async () => {
    mockFetch(provider, () =>
      Promise.resolve({ ok: false, status: 503, statusText: 'Service Unavailable' } as Response)
    );

    await expect(callPerformLookup(provider, '8.8.8.8')).rejects.toThrow(
      /abuse\.ch: all feeds failed/
    );
  });

  it('returns a result when at least one feed succeeds', async () => {
    let callCount = 0;
    mockFetch(provider, () => {
      callCount++;
      // Only the first call (URLhaus) succeeds; the rest fail
      if (callCount === 1) {
        return okJson({ query_status: 'ok', urls: [] });
      }
      return failFetch();
    });

    const result = await callPerformLookup(provider, '1.2.3.4');
    expect(result).toBeDefined();
    // Should not throw — partial success is a valid result
  });

  it('returns expected shape on full success', async () => {
    mockFetch(provider, () =>
      okJson({ query_status: 'ok', urls: [], query_status_message: '' })
    );

    const result = await callPerformLookup(provider, '1.2.3.4');
    expect(result).toMatchObject({ abuseScore: expect.any(Number) });
  });
});
