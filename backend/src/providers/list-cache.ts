interface Entry {
  list: string[];
  fetchedAt: number;
}

/** In-memory TTL cache for large provider lists (Tor exit list, blocklists). */
export function makeListCache() {
  const store = new Map<string, Entry>();
  return {
    async get(
      key: string,
      fetchFn: () => Promise<string[]>,
      ttlMs: number,
      now: () => number = () => Date.now()
    ): Promise<string[]> {
      const t = now();
      const cached = store.get(key);
      if (cached && t - cached.fetchedAt < ttlMs) {
        return cached.list;
      }
      try {
        const list = await fetchFn();
        store.set(key, { list, fetchedAt: t });
        return list;
      } catch (err) {
        if (cached) return cached.list; // availability over freshness on refresh failure
        throw err;
      }
    },
  };
}

/** Process-wide singleton so all provider instances share the cache. */
export const listCache = makeListCache();
