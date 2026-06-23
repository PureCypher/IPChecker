import { describe, it, expect, vi } from 'vitest';
import { makeListCache } from '../list-cache.js';

describe('list cache', () => {
  it('fetches once and serves cached within the TTL', async () => {
    const cache = makeListCache();
    const fetchFn = vi.fn().mockResolvedValue(['1.1.1.1', '2.2.2.2']);
    const a = await cache.get('tor', fetchFn, 60000, () => 1000);
    const b = await cache.get('tor', fetchFn, 60000, () => 1500);
    expect(a).toEqual(['1.1.1.1', '2.2.2.2']);
    expect(b).toEqual(a);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('refetches after the TTL elapses', async () => {
    const cache = makeListCache();
    const fetchFn = vi.fn().mockResolvedValueOnce(['a']).mockResolvedValueOnce(['b']);
    await cache.get('tor', fetchFn, 100, () => 1000);
    const second = await cache.get('tor', fetchFn, 100, () => 2000);
    expect(second).toEqual(['b']);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('serves stale on refresh failure', async () => {
    const cache = makeListCache();
    const fetchFn = vi.fn().mockResolvedValueOnce(['a']).mockRejectedValueOnce(new Error('down'));
    await cache.get('tor', fetchFn, 100, () => 1000);
    const second = await cache.get('tor', fetchFn, 100, () => 2000);
    expect(second).toEqual(['a']); // stale served instead of throwing
  });
});
