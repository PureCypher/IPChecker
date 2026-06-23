import { z } from 'zod';
import type { ProviderResult } from '@ipintel/shared';
import { BaseProvider } from './base-provider.js';
import { ProviderHttpError } from './provider-error.js';
import { parseProviderResponse } from './parse-response.js';

// Only the fields this provider actually reads; extra fields are preserved via passthrough().
const AbuseIPDBSchema = z
  .object({
    data: z
      .object({
        abuseConfidenceScore: z.number().optional(),
        isTor: z.boolean().optional(),
        usageType: z.string().optional(),
        isp: z.string().optional(),
        countryCode: z.string().optional(),
        lastReportedAt: z.string().nullable().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();


/**
 * AbuseIPDB provider - Threat intelligence database
 * https://docs.abuseipdb.com/
 * Free tier: 1,000 checks/day
 */
export class AbuseIPDBProvider extends BaseProvider {
  protected async performLookup(
    ip: string,
    signal: AbortSignal
  ): Promise<Partial<ProviderResult>> {
    if (!this.config.apiKey) {
      throw new Error('AbuseIPDB API key is required');
    }

    const url = `${this.config.baseUrl}/check`;
    const params = new URLSearchParams({
      ipAddress: ip,
      maxAgeInDays: '90',
      verbose: 'true',
    });

    const response = await this.fetchWithTimeout(
      `${url}?${params}`,
      {
        headers: {
          Key: this.config.apiKey,
          Accept: 'application/json',
        },
        signal,
      },
      this.config.timeoutMs
    );

    if (!response.ok) {
      throw new ProviderHttpError(
        `AbuseIPDB returned ${response.status}: ${response.statusText}`,
        response.status,
        response.headers.get('retry-after')
      );
    }

    const result = parseProviderResponse(AbuseIPDBSchema, await response.json(), this.config.name);
    const data = result.data;

    if (!data) {
      throw new Error('AbuseIPDB returned invalid response');
    }

    const abuseScore = data.abuseConfidenceScore || 0;

    // Extract threat indicators
    const isTor = data.isTor === true ? true : undefined;
    const isVpn = data.usageType?.toLowerCase().includes('vpn') ? true : undefined;
    const isProxy = data.usageType?.toLowerCase().includes('proxy') ? true : undefined;
    const isHosting = data.usageType?.toLowerCase().includes('hosting') ||
                      data.usageType?.toLowerCase().includes('data center') ? true : undefined;

    return {
      asn: data.isp ? undefined : undefined, // AbuseIPDB doesn't provide ASN directly
      org: data.isp || null,
      country: data.countryCode || null,
      region: null,
      city: null,
      latitude: null,
      longitude: null,
      timezone: null,
      isTor,
      isVpn,
      isProxy,
      isHosting,
      abuseScore,
      lastSeen: data.lastReportedAt || null,
      raw: data as unknown as Record<string, unknown>,
    };
  }
}
