import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BlocklistDeProvider } from '../blocklistde.js';
import type { ProviderConfig } from '@ipintel/shared';

const config: ProviderConfig = {
  name: 'blocklistde',
  enabled: true,
  timeoutMs: 5000,
  trustRank: 6,
};

type PerformLookup = (ip: string, signal: AbortSignal) => Promise<unknown>;

function makeProvider() {
  return new BlocklistDeProvider(config);
}

function callPerformLookup(provider: BlocklistDeProvider, ip: string) {
  return (provider as unknown as { performLookup: PerformLookup }).performLookup(
    ip,
    new AbortController().signal
  );
}

function mockFetch(provider: BlocklistDeProvider, impl: () => Promise<Response>) {
  return vi.spyOn(
    provider as unknown as { fetchWithTimeout: () => Promise<Response> },
    'fetchWithTimeout'
  ).mockImplementation(impl);
}

function okText(body: string): Promise<Response> {
  return Promise.resolve({
    ok: true,
    text: () => Promise.resolve(body),
  } as Response);
}

function failFetch(): Promise<Response> {
  return Promise.reject(new Error('network error'));
}

function notOk(): Promise<Response> {
  return Promise.resolve({ ok: false, status: 503 } as Response);
}

describe('BlocklistDeProvider.performLookup', () => {
  let provider: BlocklistDeProvider;

  beforeEach(() => {
    provider = makeProvider();
  });

  it('throws when all list fetches fail with network error', async () => {
    mockFetch(provider, failFetch);

    await expect(callPerformLookup(provider, '1.2.3.4')).rejects.toThrow(
      /blocklist\.de: all list fetches failed/
    );
  });

  it('throws when all lists return non-ok responses', async () => {
    mockFetch(provider, notOk);

    await expect(callPerformLookup(provider, '1.2.3.4')).rejects.toThrow(
      /blocklist\.de: all list fetches failed/
    );
  });

  it('returns a result when at least one list succeeds', async () => {
    let callCount = 0;
    mockFetch(provider, () => {
      callCount++;
      // First list succeeds (IP not listed), rest fail
      if (callCount === 1) {
        return okText('# comment\n10.0.0.1\n10.0.0.2\n');
      }
      return failFetch();
    });

    const result = await callPerformLookup(provider, '1.2.3.4');
    expect(result).toBeDefined();
    expect(result).toMatchObject({ abuseScore: expect.any(Number) });
  });

  it('detects listed IP when found in a blocklist', async () => {
    const ip = '5.5.5.5';
    mockFetch(provider, () => okText(`# ssh blocklist\n${ip}\n1.1.1.1\n`));

    const result = (await callPerformLookup(provider, ip)) as { abuseScore: number };
    expect(result.abuseScore).toBeGreaterThan(0);
  });

  it('returns abuseScore 0 when IP not found in any list', async () => {
    mockFetch(provider, () => okText('# comment\n10.0.0.1\n'));

    const result = (await callPerformLookup(provider, '1.2.3.4')) as { abuseScore: number };
    expect(result.abuseScore).toBe(0);
  });
});
