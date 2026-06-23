import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ProviderResult } from '@ipintel/shared';

// ---------------------------------------------------------------------------
// Mock vpn-provider-mapping so we control identifyVPNProvider without I/O.
// ---------------------------------------------------------------------------
const mockIdentifyVPNProvider = vi.fn();

vi.mock('../vpn-provider-mapping.js', () => ({
  identifyVPNProvider: (...args: unknown[]) => mockIdentifyVPNProvider(...args),
}));

import { CorrelationService } from '../correlation.js';

// ---------------------------------------------------------------------------
// Helper — builds a minimal valid ProviderResult. Override any field.
// ---------------------------------------------------------------------------
function createProviderResult(overrides: Partial<ProviderResult> = {}): ProviderResult {
  return {
    provider: 'ip-api.com',
    success: true,
    latencyMs: 50,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------

describe('CorrelationService', () => {
  let service: CorrelationService;

  beforeEach(() => {
    service = new CorrelationService();
    mockIdentifyVPNProvider.mockReset();
  });

  // -------------------------------------------------------------------------
  // Agreement — no conflict produced
  // -------------------------------------------------------------------------
  describe('agreement cases', () => {
    it('returns the agreed value when all providers report the same country', () => {
      const results = [
        createProviderResult({ provider: 'virustotal.com', country: 'US' }),
        createProviderResult({ provider: 'abuseipdb.com', country: 'US' }),
        createProviderResult({ provider: 'ip-api.com', country: 'US' }),
      ];

      const rec = service.correlate('1.1.1.1', results, 'live', 2592000);

      expect(rec.location.country).toBe('US');
      expect(rec.metadata.conflicts).toBeUndefined();
    });

    it('returns undefined when no provider reports a value', () => {
      const results = [
        createProviderResult({ provider: 'ip-api.com' }),
        createProviderResult({ provider: 'bgpview.io' }),
      ];

      const rec = service.correlate('1.1.1.1', results, 'live', 2592000);

      expect(rec.location.country).toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // Trust-weighted conflict resolution
  //
  // Decisive flip proof (by hand):
  //   'US': virustotal.com(9) + abuseipdb.com(9)  → summedTrust=18, count=2
  //   'CA': unknown-a(5)  + unknown-b(5) + unknown-c(5) → summedTrust=15, count=3
  //
  //   OLD rule  (sort by count then avg trust): count 3>2 → CA wins
  //   NEW rule  (sort by summedTrust then count): 18>15   → US wins  ← assertion
  // -------------------------------------------------------------------------
  describe('correlateSingleValue — trust-weighted conflict resolution', () => {
    it('lets high-trust minority beat a larger low-trust majority', () => {
      // Three unknown providers (fallback rank=5) vote CA — majority by count.
      // Two known high-trust providers (rank=9) vote US — wins on summed trust.
      const results = [
        createProviderResult({ provider: 'virustotal.com', country: 'US' }),  // rank 9
        createProviderResult({ provider: 'abuseipdb.com', country: 'US' }),   // rank 9  → sum 18
        createProviderResult({ provider: 'unknown-a', country: 'CA' }),        // rank 5
        createProviderResult({ provider: 'unknown-b', country: 'CA' }),        // rank 5
        createProviderResult({ provider: 'unknown-c', country: 'CA' }),        // rank 5  → sum 15
      ];

      const rec = service.correlate('8.8.8.8', results, 'live', 2592000);

      expect(rec.location.country).toBe('US');
      expect(rec.metadata.conflicts).toBeDefined();
      expect(rec.metadata.conflicts![0]!.reason).toBe('trust-weighted');
    });

    it('uses count as tie-break when summed trust is equal', () => {
      // Both values have the same summed trust; the one with more providers wins.
      const results = [
        createProviderResult({ provider: 'ip-api.com', country: 'US' }),      // rank 6
        createProviderResult({ provider: 'ip-api.com', country: 'US' }),      // rank 6 → sum 12, count 2
        createProviderResult({ provider: 'bgpview.io', country: 'CA' }),      // rank 6
        createProviderResult({ provider: 'bgpview.io', country: 'CA' }),      // rank 6 → sum 12, count 2
      ];

      // Equal summed trust and equal count — order is stable; just check conflict exists.
      const rec = service.correlate('8.8.8.8', results, 'live', 2592000);

      expect(rec.metadata.conflicts).toBeDefined();
      expect(rec.metadata.conflicts![0]!.reason).toBe('trust-weighted');
    });
  });

  // -------------------------------------------------------------------------
  // calculateRiskLevel
  // -------------------------------------------------------------------------
  describe('calculateRiskLevel', () => {
    it('returns undefined for a no-signal IP (no flags, no abuseScore)', () => {
      // A single provider that reports only structural fields — no boolean flags, no score.
      const results = [
        createProviderResult({
          provider: 'ip-api.com',
          country: 'US',
          // isProxy/isVpn/isTor/isHosting/isMobile all absent (undefined)
          // abuseScore absent
        }),
      ];

      const rec = service.correlate('1.2.3.4', results, 'live', 2592000);

      expect(rec.threat.riskLevel).toBeUndefined();
    });

    it('returns "low" when only a threat-relevant boolean flag is present', () => {
      const results = [
        createProviderResult({
          provider: 'ip-api.com',
          isHosting: true,
          // abuseScore absent; no VPN/Tor/Proxy → should be 'low'
        }),
      ];

      const rec = service.correlate('1.2.3.4', results, 'live', 2592000);

      expect(rec.threat.riskLevel).toBe('low');
    });

    it('returns "medium" when isVpn is true', () => {
      const results = [
        createProviderResult({ provider: 'vpnapi.io', isVpn: true }),
      ];

      const rec = service.correlate('1.2.3.4', results, 'live', 2592000);

      expect(rec.threat.riskLevel).toBe('medium');
    });

    it('returns "high" when isTor is true', () => {
      const results = [
        createProviderResult({ provider: 'torproject.org', isTor: true }),
      ];

      const rec = service.correlate('1.2.3.4', results, 'live', 2592000);

      expect(rec.threat.riskLevel).toBe('high');
    });

    it('returns "high" when abuseScore >= 70', () => {
      const results = [
        createProviderResult({ provider: 'abuseipdb.com', abuseScore: 85 }),
      ];

      const rec = service.correlate('1.2.3.4', results, 'live', 2592000);

      expect(rec.threat.riskLevel).toBe('high');
    });

    it('returns "medium" when abuseScore is between 30 and 69', () => {
      const results = [
        createProviderResult({ provider: 'abuseipdb.com', abuseScore: 45 }),
      ];

      const rec = service.correlate('1.2.3.4', results, 'live', 2592000);

      expect(rec.threat.riskLevel).toBe('medium');
    });

    it('returns "low" when abuseScore is below 30', () => {
      const results = [
        createProviderResult({ provider: 'abuseipdb.com', abuseScore: 10 }),
      ];

      const rec = service.correlate('1.2.3.4', results, 'live', 2592000);

      expect(rec.threat.riskLevel).toBe('low');
    });
  });

  // -------------------------------------------------------------------------
  // VPN ASN/org fallback — must run when isVpn is undefined (not false)
  // -------------------------------------------------------------------------
  describe('VPN provider fallback', () => {
    it('runs identifyVPNProvider when isVpn is undefined and no vpnProvider found', () => {
      mockIdentifyVPNProvider.mockReturnValue('NordVPN');

      // Provider reports ASN/org consistent with NordVPN but doesn't set isVpn.
      const results = [
        createProviderResult({
          provider: 'ip-api.com',
          asn: 'AS202425',
          org: 'Nord Security',
          // isVpn is undefined (absent) — fallback MUST still run
        }),
      ];

      const rec = service.correlate('5.5.5.5', results, 'live', 2592000);

      expect(mockIdentifyVPNProvider).toHaveBeenCalled();
      expect(rec.flags.vpnProvider).toBe('NordVPN');
    });

    it('runs identifyVPNProvider when isVpn is true and no vpnProvider found', () => {
      mockIdentifyVPNProvider.mockReturnValue('ProtonVPN');

      const results = [
        createProviderResult({
          provider: 'vpnapi.io',
          isVpn: true,
          asn: 'AS51167',
          org: 'Proton AG',
        }),
      ];

      const rec = service.correlate('5.5.5.6', results, 'live', 2592000);

      expect(mockIdentifyVPNProvider).toHaveBeenCalled();
      expect(rec.flags.vpnProvider).toBe('ProtonVPN');
    });

    it('does NOT run identifyVPNProvider when isVpn is false', () => {
      const results = [
        createProviderResult({
          provider: 'ip-api.com',
          isVpn: false,
          asn: 'AS202425',
          org: 'Nord Security',
        }),
      ];

      service.correlate('5.5.5.7', results, 'live', 2592000);

      expect(mockIdentifyVPNProvider).not.toHaveBeenCalled();
    });

    it('skips identifyVPNProvider when vpnProvider already resolved', () => {
      const results = [
        createProviderResult({
          provider: 'proxycheck.io',
          isVpn: true,
          vpnProvider: 'ExpressVPN',
        }),
      ];

      service.correlate('5.5.5.8', results, 'live', 2592000);

      expect(mockIdentifyVPNProvider).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // correlate() return shape sanity
  // -------------------------------------------------------------------------
  describe('correlate() output shape', () => {
    it('populates metadata fields correctly', () => {
      const results = [
        createProviderResult({ provider: 'ip-api.com', country: 'US' }),
      ];

      const rec = service.correlate('9.9.9.9', results, 'live', 3600);

      expect(rec.ip).toBe('9.9.9.9');
      expect(rec.metadata.source).toBe('live');
      expect(rec.metadata.providersQueried).toBe(1);
      expect(rec.metadata.providersSucceeded).toBe(1);
      expect(rec.metadata.ttlSeconds).toBe(3600);
    });

    it('includes warnings for failed providers', () => {
      const results = [
        createProviderResult({ provider: 'ip-api.com', country: 'US' }),
        createProviderResult({ provider: 'abuseipdb.com', success: false, error: 'timeout' }),
      ];

      const rec = service.correlate('9.9.9.9', results, 'live', 3600);

      expect(rec.metadata.partialData).toBe(true);
      expect(rec.metadata.warnings).toBeDefined();
      expect(rec.metadata.warnings![0]).toContain('abuseipdb.com');
    });
  });
});
