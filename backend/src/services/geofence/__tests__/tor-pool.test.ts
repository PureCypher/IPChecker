import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TorPool } from '../tor-pool.js';

describe('TorPool', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the configured country list with names', () => {
    const pool = new TorPool({
      us: { host: 'tor-us', port: 9050 },
      gb: { host: 'tor-gb', port: 9050 },
    });
    const regions = pool.listRegions();
    expect(regions.map((r) => r.code).sort()).toEqual(['gb', 'us']);
    expect(regions.find((r) => r.code === 'us')?.name).toBe('United States');
  });

  it('marks a region unhealthy when its TCP probe fails', async () => {
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    vi.spyOn(pool as unknown as { probe: (t: { host: string; port: number }) => Promise<boolean> }, 'probe').mockResolvedValue(false);
    await pool.healthCheck();
    expect(pool.isHealthy('us')).toBe(false);
  });

  it('marks a region healthy when its TCP probe succeeds', async () => {
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    vi.spyOn(pool as unknown as { probe: (t: { host: string; port: number }) => Promise<boolean> }, 'probe').mockResolvedValue(true);
    await pool.healthCheck();
    expect(pool.isHealthy('us')).toBe(true);
  });

  it('returns the SOCKS target for a known healthy region', async () => {
    const pool = new TorPool({ de: { host: 'tor-de', port: 9051 } });
    vi.spyOn(pool as unknown as { probe: (t: { host: string; port: number }) => Promise<boolean> }, 'probe').mockResolvedValue(true);
    await pool.healthCheck();
    expect(pool.getSocksTarget('de')).toEqual({ host: 'tor-de', port: 9051 });
  });

  it('returns null for an unknown region', () => {
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    expect(pool.getSocksTarget('xx')).toBeNull();
  });
});
