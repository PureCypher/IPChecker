import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CiscoTalosProvider } from '../cisco-talos.js';
import type { ProviderConfig } from '@ipintel/shared';

const config: ProviderConfig = {
  name: 'cisco-talos',
  enabled: true,
  timeoutMs: 5000,
  trustRank: 8,
};

type PerformLookup = (ip: string, signal: AbortSignal) => Promise<unknown>;

function makeProvider() {
  return new CiscoTalosProvider(config);
}

function callPerformLookup(provider: CiscoTalosProvider, ip: string) {
  return (provider as unknown as { performLookup: PerformLookup }).performLookup(
    ip,
    new AbortController().signal
  );
}

function mockFetch(provider: CiscoTalosProvider, impl: () => Promise<Response>) {
  return vi.spyOn(
    provider as unknown as { fetchWithTimeout: () => Promise<Response> },
    'fetchWithTimeout'
  ).mockImplementation(impl);
}

function okHtml(body: string): Promise<Response> {
  return Promise.resolve({
    ok: true,
    text: () => Promise.resolve(body),
  } as Response);
}

const GOOD_HTML = `
  <html>
    <body>
      <span>Email Reputation: Good</span>
      <span>Web Reputation: Good</span>
    </body>
  </html>
`;

const EMPTY_HTML = `<html><body><p>No data available</p></body></html>`;
const CAPTCHA_HTML = `<html><body><p>Please complete CAPTCHA to continue</p></body></html>`;
const ACCESS_DENIED_HTML = `<html><body><h1>Access Denied</h1></body></html>`;

describe('CiscoTalosProvider.performLookup', () => {
  let provider: CiscoTalosProvider;

  beforeEach(() => {
    provider = makeProvider();
  });

  it('throws when page has no extractable reputation fields', async () => {
    mockFetch(provider, () => okHtml(EMPTY_HTML));

    await expect(callPerformLookup(provider, '8.8.8.8')).rejects.toThrow(
      /cisco-talos: could not extract reputation/
    );
  });

  it('throws when page looks like a CAPTCHA block', async () => {
    mockFetch(provider, () => okHtml(CAPTCHA_HTML));

    await expect(callPerformLookup(provider, '8.8.8.8')).rejects.toThrow(
      /cisco-talos: could not extract reputation/
    );
  });

  it('throws when page returns "access denied"', async () => {
    mockFetch(provider, () => okHtml(ACCESS_DENIED_HTML));

    await expect(callPerformLookup(provider, '8.8.8.8')).rejects.toThrow(
      /cisco-talos: could not extract reputation/
    );
  });

  it('throws when fetch fails with network error', async () => {
    mockFetch(provider, () => Promise.reject(new Error('ECONNREFUSED')));

    await expect(callPerformLookup(provider, '8.8.8.8')).rejects.toThrow(
      /Cisco Talos connection failed/
    );
  });

  it('returns result with abuseScore when reputation is extractable', async () => {
    mockFetch(provider, () => okHtml(GOOD_HTML));

    const result = (await callPerformLookup(provider, '8.8.8.8')) as {
      abuseScore: number;
      raw: { emailReputation: string; webReputation: string };
    };
    expect(result.abuseScore).toBe(10);
    expect(result.raw.emailReputation).toBe('good');
    expect(result.raw.webReputation).toBe('good');
  });

  it('returns abuseScore 75 for poor reputation', async () => {
    const poorHtml = `<html><body>Email Reputation: Poor</body></html>`;
    mockFetch(provider, () => okHtml(poorHtml));

    const result = (await callPerformLookup(provider, '1.2.3.4')) as { abuseScore: number };
    expect(result.abuseScore).toBe(75);
  });
});
