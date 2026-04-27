import { connect } from 'node:net';
import type { RegionDescriptor, SocksTarget } from './types.js';

/**
 * ISO-3166-1 alpha-2 → country name.
 * Only the codes we expose are listed; expand as the pool grows.
 */
const COUNTRY_NAMES: Record<string, string> = {
  us: 'United States',
  gb: 'United Kingdom',
  de: 'Germany',
  fr: 'France',
  nl: 'Netherlands',
  jp: 'Japan',
  sg: 'Singapore',
  au: 'Australia',
  ca: 'Canada',
  br: 'Brazil',
};

const PROBE_TIMEOUT_MS = 3_000;

/**
 * Registry of country-code -> Tor SOCKS endpoint with periodic health checks.
 * Health is determined by a TCP connect probe to the SOCKS port.
 */
export class TorPool {
  private readonly targets: Record<string, SocksTarget>;
  private readonly health: Map<string, boolean> = new Map();

  constructor(targets: Record<string, SocksTarget>) {
    this.targets = { ...targets };
    for (const code of Object.keys(this.targets)) {
      this.health.set(code, false);
    }
  }

  listRegions(): RegionDescriptor[] {
    return Object.keys(this.targets).map((code) => ({
      code,
      name: COUNTRY_NAMES[code] ?? code.toUpperCase(),
      healthy: this.health.get(code) ?? false,
    }));
  }

  getHealthyRegions(): RegionDescriptor[] {
    return this.listRegions().filter((r) => r.healthy);
  }

  isHealthy(code: string): boolean {
    return this.health.get(code) ?? false;
  }

  getSocksTarget(code: string): SocksTarget | null {
    return this.targets[code] ?? null;
  }

  /** Run a probe against every configured region in parallel. */
  async healthCheck(): Promise<void> {
    await Promise.all(
      Object.entries(this.targets).map(async ([code, target]) => {
        const ok = await this.probe(target);
        this.health.set(code, ok);
      })
    );
  }

  /**
   * TCP-connect probe — opens a socket, immediately closes it on success.
   * Overridable in tests via `vi.spyOn(pool, 'probe')`.
   */
  protected probe(target: SocksTarget): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = connect({ host: target.host, port: target.port });
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(false);
      }, PROBE_TIMEOUT_MS);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.end();
        resolve(true);
      });
      socket.once('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
  }
}
