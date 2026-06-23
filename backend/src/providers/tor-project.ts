import type { ProviderResult } from '@ipintel/shared';
import { getEnvNumber } from '../utils/helpers.js';
import { listCache } from './list-cache.js';
import { BaseProvider } from './base-provider.js';

/**
 * Tor Project Exit Node Provider
 * Checks if IP is a known Tor exit node
 * API: https://check.torproject.org/torbulkexitlist
 * Cost: Free
 */
export class TorProjectProvider extends BaseProvider {
  protected async performLookup(
    ip: string,
    signal: AbortSignal
  ): Promise<Partial<ProviderResult>> {
    // Fetch the bulk exit list
    const exitNodes = await listCache.get(
      'tor-exit-list',
      async () => {
        const response = await this.fetchWithTimeout(
          'https://check.torproject.org/torbulkexitlist',
          { signal },
          this.config.timeoutMs
        );
        if (!response.ok) {
          throw new Error(`Tor Project returned ${response.status}: ${response.statusText}`);
        }
        const text = await response.text();
        return text.split('\n').filter((line) => line && !line.startsWith('#'));
      },
      getEnvNumber('TOR_LIST_TTL_MS', 3600000) // 1h default
    );

    const isTorExit = exitNodes.includes(ip);

    return {
      isTor: isTorExit,
      abuseScore: isTorExit ? 50 : 0, // Tor isn't malicious but flagged for anonymity
      raw: {
        isTorExitNode: isTorExit,
        totalExitNodes: exitNodes.length,
        note: isTorExit
          ? 'This IP is a Tor exit node - traffic is anonymized'
          : 'Not a Tor exit node',
      },
    };
  }
}
