import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProxyCheckProvider } from '../proxycheck.js';
import type { ProviderConfig } from '@ipintel/shared';

const DEFAULT_BASE_URL = 'https://proxycheck.io/v2';
const CUSTOM_BASE_URL = 'https://proxy.internal.example.com/v2';

type PerformLookup = (ip: string, signal: AbortSignal) => Promise<unknown>;

function makeProvider(baseUrl?: string): ProxyCheckProvider {
  const config: ProviderConfig = {
    name: 'proxycheck.io',
    enabled: true,
    baseUrl: baseUrl ?? DEFAULT_BASE_URL,
    timeoutMs: 5000,
    trustRank: 8,
  };
  return new ProxyCheckProvider(config);
}

function makeIpResponse(ip: string): Record<string, unknown> {
  return {
    status: 'ok',
    [ip]: {
      proxy: 'no',
      type: null,
      risk: 0,
      isocode: 'US',
      country: 'United States',
      city: 'Los Angeles',
      region: 'California',
      latitude: 34.05,
      longitude: -118.24,
      port: null,
      seen: null,
      attackhistory: false,
      operator: null,
      provider: 'Test ISP',
    },
  };
}

function captureRequestUrl(provider: ProxyCheckProvider): { url: string | null } {
  const captured: { url: string | null } = { url: null };

  vi.spyOn(
    provider as unknown as { fetchWithTimeout: (...args: unknown[]) => Promise<Response> },
    'fetchWithTimeout'
  ).mockImplementation(async (url: unknown) => {
    captured.url = url as string;
    // Extract the IP from the captured URL so the response key matches
    const urlStr = url as string;
    const match = urlStr.match(/\/([^/?]+)\?/);
    const ip = match ? match[1] : '1.2.3.4';
    return {
      ok: true,
      json: () => Promise.resolve(makeIpResponse(ip)),
    } as unknown as Response;
  });

  return captured;
}

function callPerformLookup(provider: ProxyCheckProvider, ip: string): Promise<unknown> {
  return (provider as unknown as { performLookup: PerformLookup }).performLookup(
    ip,
    new AbortController().signal
  );
}

describe('ProxyCheckProvider — baseUrl routing (#4)', () => {
  let provider: ProxyCheckProvider;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the default baseUrl when no custom value is supplied', async () => {
    provider = makeProvider(DEFAULT_BASE_URL);
    const captured = captureRequestUrl(provider);

    await callPerformLookup(provider, '1.2.3.4');

    expect(captured.url).not.toBeNull();
    expect(captured.url).toMatch(new RegExp(`^${DEFAULT_BASE_URL}/1\\.2\\.3\\.4`));
  });

  it('uses a custom baseUrl from config instead of the hardcoded literal', async () => {
    provider = makeProvider(CUSTOM_BASE_URL);
    const captured = captureRequestUrl(provider);

    await callPerformLookup(provider, '1.2.3.4');

    expect(captured.url).not.toBeNull();
    expect(captured.url).toMatch(new RegExp(`^${CUSTOM_BASE_URL}/1\\.2\\.3\\.4`));
    expect(captured.url).not.toContain(DEFAULT_BASE_URL);
  });

  it('URL contains the IP address segment', async () => {
    provider = makeProvider(CUSTOM_BASE_URL);
    const captured = captureRequestUrl(provider);

    await callPerformLookup(provider, '8.8.8.8');

    expect(captured.url).toContain('/8.8.8.8');
  });

  it('falls back to the canonical URL when baseUrl is undefined', async () => {
    // Construct directly without baseUrl to exercise the provider's ?? fallback.
    // ProviderConfigSchema requires baseUrl (z.string().url()), so we cast to
    // bypass the type — this deliberately tests runtime behaviour, not schema validation.
    const config = {
      name: 'proxycheck.io',
      enabled: true,
      timeoutMs: 5000,
      trustRank: 8,
    } as unknown as ProviderConfig;
    provider = new ProxyCheckProvider(config);
    const captured = captureRequestUrl(provider);

    await callPerformLookup(provider, '1.2.3.4');

    expect(captured.url).not.toBeNull();
    expect(captured.url).toMatch(new RegExp(`^${DEFAULT_BASE_URL}/1\\.2\\.3\\.4`));
  });
});
