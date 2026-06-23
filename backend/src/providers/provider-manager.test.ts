import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ProviderManager } from './provider-manager.js';
import type { ProviderResult } from '@ipintel/shared';

// A fake provider that records max concurrent overlap and resolves after a tick.
function makeFakeProvider(name: string, active: { now: number; max: number }) {
  return {
    config: { name, enabled: true },
    isEnabled: () => true,
    async lookup(): Promise<ProviderResult> {
      active.now++;
      active.max = Math.max(active.max, active.now);
      await new Promise((r) => setTimeout(r, 20));
      active.now--;
      return { provider: name, success: true, latencyMs: 20 };
    },
  };
}

describe('ProviderManager.queryAll concurrency', () => {
  let pm: ProviderManager;
  beforeEach(() => {
    process.env.PROVIDER_CONCURRENCY = '4';
    pm = new ProviderManager();
  });
  afterEach(() => {
    delete process.env.PROVIDER_CONCURRENCY;
  });

  it('runs more than 4 providers concurrently (no longer capped at the old default)', async () => {
    const active = { now: 0, max: 0 };
    const fakes = Array.from({ length: 10 }, (_, i) => makeFakeProvider(`p${i}`, active));
    (pm as unknown as { providers: unknown[] }).providers = fakes;

    // With the old shared limiter capped at 4, active.max would be ≤ 4.
    // With a per-request limiter reading PROVIDER_CONCURRENCY at call time,
    // we can raise it without reconstructing ProviderManager.
    process.env.PROVIDER_CONCURRENCY = '16';
    await pm.queryAll('8.8.8.8', 5000);

    expect(active.max).toBeGreaterThan(4);
  });

  it('two concurrent queryAll calls each get their own concurrency slots', async () => {
    // With a shared limiter(4), two simultaneous queryAll calls (5 providers each)
    // compete for the same 4 slots — total observed max is still ≤ 4.
    // With per-request limiters the two calls each get their own 4 slots,
    // so the global max can reach 8.
    const active = { now: 0, max: 0 };
    const fakes = Array.from({ length: 5 }, (_, i) => makeFakeProvider(`p${i}`, active));

    const pm2 = new ProviderManager();
    (pm as unknown as { providers: unknown[] }).providers = fakes;
    (pm2 as unknown as { providers: unknown[] }).providers = fakes;

    await Promise.all([pm.queryAll('1.1.1.1', 5000), pm2.queryAll('8.8.8.8', 5000)]);

    // Each call has its own limiter(4), so both can run 4 simultaneously → max ≥ 5.
    // A shared limiter(4) would cap the combined total at 4.
    expect(active.max).toBeGreaterThan(4);
  });
});
