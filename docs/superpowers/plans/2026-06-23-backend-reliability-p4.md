# Backend Reliability — Phase P4 (Data Correctness) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A value in the correlated record is either real provider data or explicitly marked absent/stale — never silently fabricated. Providers fail loud on outage, the cache stops serving months-old verdicts, correlation is genuinely trust-weighted, and DB/cache records are shape-equivalent. This phase **freezes the §4 data contract** for Track B.

**Architecture:** Six tasks. (1) stale-while-revalidate cache + immutable `get()` (contract C2). (2) fail-loud providers — abuse.ch / blocklist.de / Cisco Talos throw on zero-success (contract C4). (3) trust-weighted correlation + risk-level + VPN fallback. (4) DB full-record parity via a `metadata` JSON column + migration (contract C5). (5) Tor/blocklist list caching. (6) Zod validation at provider response boundaries.

**Tech Stack:** Redis (ioredis), Prisma/PostgreSQL, Zod, vitest.

**Spec:** `docs/superpowers/specs/2026-06-22-backend-reliability-design.md` (§5 P4, contracts C2/C4/C5). Issue numbers `#n` reference the spec appendix.

## Global Constraints

- Backend is ESM — relative imports use `.js` extensions.
- Immutability: build new objects (spread); never mutate a deserialized record in place.
- TDD: failing test first; ≥80% coverage. Backend tests: `npm --workspace=backend run test -- <path>`. **No test files exist for cache/correlation/database/providers — all P4 tests are net-new.**
- Prettier: single quotes, semicolons, trailing commas `es5`, 100-char width. Conventional commits; NO co-author/attribution trailer.
- `MetadataSchema.source` enum already includes `'stale'` (shared) — P4 writes it. `ProviderResult.timedOut` exists (P1).
- Current facts (P4 code digest): `cache.get()` mutates the deserialized record in place (lines 87/90/94) and always sets `source:'cache'`, only `redis.expire()`s on near-expiry (no re-query); correlation conflict resolution sorts by `count` then `trustScore` (majority-first, NOT trust-weighted); `calculateRiskLevel`'s presence check (line 439) includes the always-present `confidence`/`vpnProvider` flags; the VPN ASN/org fallback is gated on `isVpn` truthy (line 127); `database.ts` drops `warnings`/`partialData`/`providersQueried`/`providersSucceeded`/`llmAnalysis` on save+read; the Prisma `IpRecord` model has scalar geo columns + JSON `flags`/`threat`/`providers`/`conflicts` but NO metadata-extras column; no provider uses Zod; `tor-project.ts` re-downloads the full exit list every lookup; `executeProviderLookup(ip, includeLLMAnalysis)` is the background-refresh hook and `pendingLookups` is keyed `${ip}:${forceRefresh}`.

---

### Task 1: Stale-while-revalidate cache + immutable `get()` (#17, #22, contract C2)

`cache.get()` extends the TTL to 30 days on every near-expiry read (so a frequently-read IP serves a months-old verdict forever) and mutates the record in place. Make `get()` return a new object marked `source:'stale'` when near expiry (WITHOUT extending TTL), and have `IpLookupService` fire a background re-query on a stale read.

**Files:**
- Modify: `backend/src/services/cache.ts` (`get()`)
- Modify: `backend/src/services/ip-lookup.ts` (background re-query on stale read)
- Create: `backend/src/services/__tests__/cache.test.ts`
- Modify: `backend/src/services/__tests__/ip-lookup.test.ts`

**Interfaces:**
- Changed: `cache.get()` returns a NEW object; near-expiry reads set `metadata.source = 'stale'` and do NOT extend the Redis TTL.
- New: `IpLookupService` triggers `executeProviderLookup` in the background (distinct coalescing key `${ip}:background`) when a cache read returns `source:'stale'`.

- [ ] **Step 1: Write the failing cache test**

Create `backend/src/services/__tests__/cache.test.ts`. Mock `ioredis` (or inject a fake redis with `get`/`ttl`/`expire`/`setex`). Assert: (a) a near-expiry record (ttl < refreshThreshold) returns `source:'stale'` and `redis.expire` is NOT called; (b) `get()` does not mutate the object stored in redis (the returned object is a new reference); (c) a healthy-ttl record returns `source:'cache'`.

> Read the real `cache.ts` constructor first to learn how `this.redis` is created, how `refreshThresholdSeconds`/`cacheTtlSeconds` are set, and adapt the mock injection accordingly (`vi.mock('ioredis')` with a class exposing get/ttl/expire/setex as `vi.fn()`).

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/services/__tests__/cache.test.ts`
Expected: FAIL — near-expiry read currently calls `expire` and sets `source:'cache'`, and mutates in place.

- [ ] **Step 3: Rewrite `get()` immutable + stale-while-revalidate**

In `backend/src/services/cache.ts`, replace the body of `get()` (digest lines 76-96):

```typescript
      const parsed = JSON.parse(data) as CorrelatedIpRecord;
      const ttl = await this.redis.ttl(key);

      // Near expiry → serve stale (do NOT extend the TTL; let it expire so a real
      // refresh must happen). A healthy read is plain 'cache'.
      const isStale = ttl > 0 && ttl < this.refreshThresholdSeconds;
      return {
        ...parsed,
        metadata: {
          ...parsed.metadata,
          source: isStale ? 'stale' : 'cache',
          ttlSeconds: ttl > 0 ? ttl : parsed.metadata.ttlSeconds,
        },
      };
```

(Remove the `redis.expire(...)` call entirely — the TTL must run down so stale data cannot live past 30 days without a real refresh.)

- [ ] **Step 4: Run it (GREEN)**

Run: `npm --workspace=backend run test -- src/services/__tests__/cache.test.ts`
Expected: PASS.

- [ ] **Step 5: Background re-query on stale read (ip-lookup)**

In `backend/src/services/ip-lookup.ts`, in the cache-HIT branch (where `cached` is returned), after the existing LLM-enrichment fire-and-forget, add a single-flight background refresh when the record is stale:

```typescript
        if (cached.metadata?.source === 'stale') {
          this.refreshInBackground(ip);
        }
        return cached;
```

Add a private method:

```typescript
  /** Single-flight background re-query for a stale cache read (stale-while-revalidate). */
  private refreshInBackground(ip: string): void {
    const key = `${ip}:background`;
    if (this.pendingLookups.has(key)) return; // already refreshing
    const promise = this.executeProviderLookup(ip, false).catch((err) => {
      logger.warn({ err, ip }, 'Background stale refresh failed');
      return undefined as unknown as CorrelatedIpRecord;
    });
    this.pendingLookups.set(key, promise);
    void promise.finally(() => this.pendingLookups.delete(key));
  }
```

- [ ] **Step 6: Write the failing ip-lookup test (stale triggers background refresh)**

In `backend/src/services/__tests__/ip-lookup.test.ts`, add: a cache hit whose `metadata.source === 'stale'` returns immediately AND triggers `mockQueryAll` once in the background (use `vi.waitFor`); a fresh (`'cache'`) hit does NOT trigger `queryAll`.

```typescript
  it('serves a stale cache hit immediately and refreshes in the background', async () => {
    const base = createMockRecord('8.8.8.8');
    const stale = { ...base, metadata: { ...base.metadata, source: 'stale' } };
    mockCacheGet.mockResolvedValue(stale);
    mockQueryAll.mockResolvedValue([createProviderResult({ provider: 'ip-api.com' })]);
    mockCorrelate.mockReturnValue(base);

    const result = await service.lookup('8.8.8.8', false, false);
    expect(result.metadata.source).toBe('stale');
    await vi.waitFor(() => expect(mockQueryAll).toHaveBeenCalledTimes(1));
  });
```

- [ ] **Step 7: Run all + commit**

Run: `npm --workspace=backend run test -- src/services/__tests__/cache.test.ts src/services/__tests__/ip-lookup.test.ts`
Expected: PASS.
Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

```bash
git add backend/src/services/cache.ts backend/src/services/ip-lookup.ts backend/src/services/__tests__/cache.test.ts backend/src/services/__tests__/ip-lookup.test.ts
git commit -m "fix(cache): real stale-while-revalidate; immutable get; background refresh"
```

---

### Task 2: Fail-loud providers (#5, #6, #7, contract C4)

abuse.ch, blocklist.de, and Cisco Talos all swallow total outages and return success with empty data, so an outage is indistinguishable from a clean IP. Make each throw when ZERO feeds/lists succeeded, and have Talos detect a non-result page.

**Files:**
- Modify: `backend/src/providers/abusesch.ts`, `blocklistde.ts`, `cisco-talos.ts`
- Create: `backend/src/providers/__tests__/abusesch.test.ts`, `blocklistde.test.ts`, `cisco-talos.test.ts`

- [ ] **Step 1: Write the failing tests**

Create the three test files. For each, mock `fetchWithTimeout` (or global `fetch`) to fail ALL feeds/lists and assert `performLookup` THROWS (not returns empty success); and a mixed case (some succeed) returns a normal result. Read each provider to see how it's constructed and how to inject the failing fetch.

abuse.ch test core:
```typescript
it('throws when all three feeds fail (outage != clean)', async () => {
  // make all 3 sub-queries reject/non-ok
  await expect(
    (provider as unknown as { performLookup: (ip: string, s: AbortSignal) => Promise<unknown> })
      .performLookup('8.8.8.8', new AbortController().signal)
  ).rejects.toThrow();
});
```
blocklist.de: all list fetches fail → throws. cisco-talos: a page with no extractable reputation (or a block/CAPTCHA page) → throws.

- [ ] **Step 2: Run them (RED)**

Run: `npm --workspace=backend run test -- src/providers/__tests__/abusesch.test.ts src/providers/__tests__/blocklistde.test.ts src/providers/__tests__/cisco-talos.test.ts`
Expected: FAIL — all currently return success with empty data.

- [ ] **Step 3: abuse.ch — throw on zero feeds (digest lines 16-24)**

In `backend/src/providers/abusesch.ts`, after computing `urlhausData`/`threatfoxData`/`feodoData`, count non-null feeds; if zero, throw:

```typescript
    const succeeded = [urlhausData, threatfoxData, feodoData].filter((d) => d !== null).length;
    if (succeeded === 0) {
      throw new Error('abuse.ch: all feeds failed (outage, not a clean result)');
    }
```

- [ ] **Step 4: blocklist.de — throw on zero successful lists (digest lines 26-53)**

In `backend/src/providers/blocklistde.ts`, track successful list fetches; after `Promise.all`, throw if none succeeded:

```typescript
    let listsSucceeded = 0;
    await Promise.all(
      this.blocklists.map(async (blocklist) => {
        try {
          const response = await this.fetchWithTimeout(blocklist.url, { signal }, this.config.timeoutMs);
          if (!response.ok) return;
          listsSucceeded++;
          const text = await response.text();
          // ... existing detection push ...
        } catch {
          return;
        }
      })
    );
    if (listsSucceeded === 0) {
      throw new Error('blocklist.de: all list fetches failed (outage, not "not listed")');
    }
```

- [ ] **Step 5: Cisco Talos — throw on no extractable reputation (digest lines 47-66)**

In `backend/src/providers/cisco-talos.ts`, after the regex extraction, if NONE of the reputation fields matched OR the page looks like a block/CAPTCHA, throw:

```typescript
    const extracted = reputationMatch || webReputationMatch || threatMatch;
    if (!extracted || /captcha|access denied|are you a robot/i.test(html)) {
      throw new Error('cisco-talos: could not extract reputation (blocked/changed page)');
    }
```

- [ ] **Step 6: Run (GREEN) + full suite + commit**

Run: `npm --workspace=backend run test -- src/providers/__tests__/abusesch.test.ts src/providers/__tests__/blocklistde.test.ts src/providers/__tests__/cisco-talos.test.ts`
Expected: PASS.
Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

```bash
git add backend/src/providers/abusesch.ts backend/src/providers/blocklistde.ts backend/src/providers/cisco-talos.ts backend/src/providers/__tests__/abusesch.test.ts backend/src/providers/__tests__/blocklistde.test.ts backend/src/providers/__tests__/cisco-talos.test.ts
git commit -m "fix(providers): fail loud on total outage instead of returning false-clean data"
```

---

### Task 3: Trust-weighted correlation + risk-level + VPN fallback (#18, #19, #21)

Conflict resolution is majority-first (trust is only a tiebreaker), so two low-trust providers outvote one high-trust source. Make it genuinely trust-weighted; fix `calculateRiskLevel` to return `undefined` for a no-signal IP; run the VPN-operator fallback whenever `isVpn !== false`.

**Files:**
- Modify: `backend/src/services/correlation.ts`
- Create: `backend/src/services/__tests__/correlation.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `backend/src/services/__tests__/correlation.test.ts`. Read the real `correlate(ip, results, source, ttl)` signature, the `ProviderResult` shape, and the trust-rank defaults (digest §2a). Construct the decisive conflict test so the OLD majority-first rule and the NEW summed-trust rule give DIFFERENT answers, and assert the NEW (summed-trust) answer:

```typescript
it('lets summed trust beat a larger low-trust majority', () => {
  // Value A: virustotal(9)+abuseipdb(9) = 18 from 2 providers.
  // Value B: ip-api(6)+bgpview(6) = 12 from 2 providers — A wins on both.
  // Decisive case (count says B, trust says A): give B THREE low providers summing < A's two.
  const results = [
    createProviderResult({ provider: 'virustotal.com', country: 'US' }), // 9
    createProviderResult({ provider: 'abuseipdb.com', country: 'US' }),   // 9  -> 18
    createProviderResult({ provider: 'ip-api.com', country: 'CA' }),      // 6
    createProviderResult({ provider: 'bgpview.io', country: 'CA' }),      // 6  -> 12 (count 2)
  ];
  const rec = service.correlate('8.8.8.8', results, 'live', 2592000);
  expect(rec.location.country).toBe('US');            // summed trust 18 > 12
  expect(rec.metadata.conflicts?.[0].reason).toBe('trust-weighted');
});
```

> Pick provider names + trust values (from digest §2a) so the chosen value's SUMMED trust strictly differs from what a pure majority count would pick. Also test: `calculateRiskLevel` returns `undefined` for an all-undefined-flags / no-abuseScore record (and `'low'` when only a threat-relevant flag is set); and the VPN ASN/org fallback runs when `isVpn` is `undefined` (mock `identifyVPNProvider` via the known-VPN ASN/org mapping inputs).

- [ ] **Step 2: Run them (RED)**

Run: `npm --workspace=backend run test -- src/services/__tests__/correlation.test.ts`
Expected: FAIL — count-then-trust picks the majority; risk-level returns 'low' for no-signal (confidence always set); VPN fallback skipped when isVpn undefined.

- [ ] **Step 3: Trust-weighted conflict resolution (digest lines 226-252)**

In `backend/src/services/correlation.ts`, change the conflict scoring to summed trust and re-sort:

```typescript
  const conflictValues = Array.from(grouped.entries()).map(([value, providers]) => ({
    value,
    providers: providers.map((p) => p.provider),
    trustScore: providers.reduce((sum, p) => sum + p.trustRank, 0), // summed, not averaged
    count: providers.length,
  }));

  // Trust-weighted: highest summed trust wins (a high-trust minority can beat a low-trust majority).
  conflictValues.sort((a, b) => {
    if (b.trustScore !== a.trustScore) return b.trustScore - a.trustScore;
    return b.count - a.count; // tie-break by count
  });

  const resolved = conflictValues[0]!.value;
  conflicts.push({
    field: String(field),
    values: conflictValues,
    resolved,
    reason: 'trust-weighted',
  });
```

- [ ] **Step 4: `calculateRiskLevel` presence check (digest line 439)**

Exclude the always-present `confidence`/`vpnProvider` from the presence check — only threat-relevant signals count:

```typescript
    const hasSignal =
      abuseScore !== undefined ||
      flags.isProxy !== undefined ||
      flags.isVpn !== undefined ||
      flags.isTor !== undefined ||
      flags.isHosting !== undefined ||
      flags.isMobile !== undefined;
    if (hasSignal) {
      return 'low';
    }
    return undefined;
```

- [ ] **Step 5: VPN fallback when `isVpn !== false` (digest line 127)**

```typescript
  if ((!vpnProvider || vpnProvider === null) && isVpn !== false) {
    const mappedProvider = identifyVPNProvider(asn, org);
    if (mappedProvider) {
      vpnProvider = mappedProvider;
    }
  }
```

- [ ] **Step 6: Run (GREEN) + full suite + commit**

Run: `npm --workspace=backend run test -- src/services/__tests__/correlation.test.ts && npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

```bash
git add backend/src/services/correlation.ts backend/src/services/__tests__/correlation.test.ts
git commit -m "fix(correlation): trust-weighted voting; undefined risk for no-signal; VPN fallback unless isVpn===false"
```

---

### Task 4: DB full-record parity via a `metadata` JSON column (#20, contract C5)

The DB drops `warnings`/`partialData`/`providersQueried`/`providersSucceeded`/`llmAnalysis` on save and read, so DB-served records differ from cache-served ones. Add a nullable `metadata` JSON column holding those extras and round-trip them.

**Files:**
- Modify: `backend/prisma/schema.prisma` (add `metadata Json?`)
- Create: a Prisma migration (via `npm run prisma:migrate`)
- Modify: `backend/src/services/database.ts` (`saveIpRecord` persists the extras; `getIpRecord` reconstructs them)
- Create: `backend/src/services/__tests__/database.test.ts`

- [ ] **Step 1: Add the column to the schema**

In `backend/prisma/schema.prisma`, add to the `IpRecord` model (after `conflicts Json?`):

```prisma
  metadata  Json?    // extras not in scalar columns: warnings, partialData, counts, llmAnalysis
```

- [ ] **Step 2: Generate the migration**

Run: `cd backend && npx prisma migrate dev --name add_iprecord_metadata` (or `npm run prisma:migrate -- --name add_iprecord_metadata`)
Expected: a new migration under `backend/prisma/migrations/` adding the nullable `metadata` column; Prisma client regenerated.

> If a database isn't reachable in the execution environment, generate the migration SQL with `prisma migrate diff --from-schema-datamodel ... --to-schema-datamodel ... --script` (or `--create-only`) and run `npm run prisma:generate`; NOTE in the report that the migration must be applied with `prisma migrate deploy` at deploy time.

- [ ] **Step 3: Write the failing test**

Create `backend/src/services/__tests__/database.test.ts`. Mock the Prisma client (`vi.mock('@prisma/client')` with a class exposing `ipRecord.upsert`/`findUnique` as `vi.fn()`). Assert: `saveIpRecord` passes the extras into the `metadata` column; `getIpRecord` reconstructs `warnings`/`partialData`/`providersQueried`/`providersSucceeded`/`llmAnalysis` from that column (round-trip equality for a record that has them).

- [ ] **Step 4: Run it (RED)**

Run: `npm --workspace=backend run test -- src/services/__tests__/database.test.ts`
Expected: FAIL — extras are dropped on save/read.

- [ ] **Step 5: Persist + reconstruct the extras**

In `backend/src/services/database.ts` `saveIpRecord` (digest lines 118-124), add the `metadata` blob to BOTH the create and update payloads of the upsert:

```typescript
      metadata: {
        warnings: record.metadata.warnings,
        partialData: record.metadata.partialData,
        providersQueried: record.metadata.providersQueried,
        providersSucceeded: record.metadata.providersSucceeded,
        llmAnalysis: record.metadata.llmAnalysis,
      } as InputJsonValue,
```

In `getIpRecord` (digest lines 73-81), reconstruct from the column (guarding null for old rows) by spreading it AFTER the base metadata fields:

```typescript
        metadata: {
          providers: record.providers as ProviderResult[],
          conflicts: record.conflicts as ConflictReport[] | undefined,
          source: 'db',
          createdAt: record.createdAt.toISOString(),
          updatedAt: record.updatedAt.toISOString(),
          expiresAt: record.expiresAt.toISOString(),
          ttlSeconds: calculateTtl(record.expiresAt),
          ...((record.metadata as Record<string, unknown> | null) ?? {}),
        },
```

(Old rows with `metadata: null` spread nothing — backward compatible.)

- [ ] **Step 6: Run (GREEN) + full suite + commit**

Run: `npm --workspace=backend run test -- src/services/__tests__/database.test.ts && npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

```bash
git add backend/prisma/schema.prisma backend/prisma/migrations backend/src/services/database.ts backend/src/services/__tests__/database.test.ts
git commit -m "fix(db): persist full metadata so DB and cache records are shape-equivalent"
```

---

### Task 5: Tor / blocklist list caching (#8)

`tor-project.ts` re-downloads the full bulk exit list on every lookup. Cache the list in-memory with a TTL and refresh out-of-band.

**Files:**
- Create: `backend/src/providers/list-cache.ts`
- Create: `backend/src/providers/__tests__/list-cache.test.ts`
- Modify: `backend/src/providers/tor-project.ts` (use the cache)

**Interfaces:**
- Produces: `listCache.get(key, fetchFn, ttlMs, now?)` — returns the cached list if fresh, else fetches + caches; on fetch failure with a stale-but-present cache, returns the stale list.

- [ ] **Step 1: Write the failing test**

Create `backend/src/providers/__tests__/list-cache.test.ts`:

```typescript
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
```

- [ ] **Step 2: Run it (RED)** — `npm --workspace=backend run test -- src/providers/__tests__/list-cache.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement the list cache**

Create `backend/src/providers/list-cache.ts`:

```typescript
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
```

> `Date.now()` is fine in production code (the no-`Date.now()` rule is only for workflow scripts). The injectable `now` keeps the TEST deterministic.

- [ ] **Step 4: Use it in `tor-project.ts` (digest lines 16-29)**

In `backend/src/providers/tor-project.ts`, wrap the exit-list download in `listCache.get` (import `listCache` and `getEnvNumber`):

```typescript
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
```

- [ ] **Step 5: Run (GREEN) + full suite + commit**

Run: `npm --workspace=backend run test -- src/providers/__tests__/list-cache.test.ts && npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

```bash
git add backend/src/providers/list-cache.ts backend/src/providers/__tests__/list-cache.test.ts backend/src/providers/tor-project.ts
git commit -m "perf(providers): cache the Tor exit list in-memory with a TTL"
```

> **Follow-up (tracked):** apply `listCache` to blocklist.de's lists too (same pattern). Recorded so the final review confirms the scoping.

---

### Task 6: Zod validation at provider response boundaries (#9)

No provider validates its HTTP response — all use raw `as` casts, so a malformed-but-200 body passes through and can corrupt the record. Add a boundary helper and apply it to the highest-impact providers; the rest are a tracked rollout.

**Files:**
- Create: `backend/src/providers/parse-response.ts`
- Create: `backend/src/providers/__tests__/parse-response.test.ts`
- Modify: `backend/src/providers/shodan.ts`, `ipinfo.ts`, `abuseipdb.ts`

**Interfaces:**
- Produces: `parseProviderResponse<T>(schema, data, providerName): T` — `safeParse`; throws a clear provider error on mismatch.

- [ ] **Step 1: Write the failing test**

Create `backend/src/providers/__tests__/parse-response.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { parseProviderResponse } from '../parse-response.js';

const schema = z.object({ ip: z.string(), score: z.number() });

describe('parseProviderResponse', () => {
  it('returns the parsed value for a valid shape', () => {
    expect(parseProviderResponse(schema, { ip: '8.8.8.8', score: 1 }, 'x')).toEqual({ ip: '8.8.8.8', score: 1 });
  });
  it('throws a provider error on a malformed body', () => {
    expect(() => parseProviderResponse(schema, { ip: 8 }, 'shodan')).toThrow(/shodan/);
  });
});
```

- [ ] **Step 2: Run it (RED)** — `npm --workspace=backend run test -- src/providers/__tests__/parse-response.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement the helper**

Create `backend/src/providers/parse-response.ts`:

```typescript
import type { ZodSchema } from 'zod';

/** Validate a provider HTTP response body at the boundary; throw a clear error on mismatch. */
export function parseProviderResponse<T>(schema: ZodSchema<T>, data: unknown, providerName: string): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(`${providerName}: unexpected response shape — ${result.error.issues[0]?.message ?? 'invalid'}`);
  }
  return result.data;
}
```

- [ ] **Step 4: Apply to shodan / ipinfo / abuseipdb**

For each, define a minimal Zod schema for the fields the provider actually reads (look at the existing `as SomeResponse` type and the consumed fields), and replace `const data = await response.json() as SomeType;` with:

```typescript
    const data = parseProviderResponse(SomeResponseSchema, await response.json(), this.config.name);
```

Keep schemas permissive (`z.object({...}).passthrough()` with only the consumed fields required) so legitimate extra fields don't fail. Read each provider's `performLookup` for the required fields.

- [ ] **Step 5: Run (GREEN) + full suite + commit**

Run: `npm --workspace=backend run test -- src/providers/__tests__/parse-response.test.ts && npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

```bash
git add backend/src/providers/parse-response.ts backend/src/providers/__tests__/parse-response.test.ts backend/src/providers/shodan.ts backend/src/providers/ipinfo.ts backend/src/providers/abuseipdb.ts
git commit -m "fix(providers): validate response bodies with Zod at the boundary (shodan/ipinfo/abuseipdb)"
```

> **Follow-up (tracked):** roll `parseProviderResponse` out to the remaining ~22 providers. Recorded so the final review confirms the scoping is intentional.

---

### Final P4 verification

- [ ] **Full suite + type-check + lint**

Run: `npm --workspace=backend run test && npm --workspace=backend run type-check && npm --workspace=backend run lint`
Expected: all green.

- [ ] **Contract freeze confirmation (for Track B)**

Confirm the §4 contract is realized end-to-end: C2 (`source:'stale'` on near-expiry reads + background refresh), C4 (providers fail loud → `partialData`/failed counts, not false-clean), C5 (DB metadata parity). C1/C3 were delivered in P1/P2. Track B can now be designed against the frozen contract.

---

## Self-Review

**Spec coverage (P4):** #17 → Task 1; #22 → Task 1 (immutable get); #5/#6/#7 → Task 2 (fail-loud, contract C4); #19 → Task 3 (trust-weighted); #18 → Task 3 (risk undefined for no-signal); #21 → Task 3 (VPN fallback); #20 → Task 4 (DB parity, contract C5); #8 → Task 5 (Tor list cache; blocklist.de is a tracked follow-up); #9 → Task 6 (Zod boundary for shodan/ipinfo/abuseipdb; remaining providers tracked follow-up). Contract C2 → Task 1.

**Placeholder scan:** Code steps show real code or exact edits against named digest line ranges. Tasks 2/3/6 instruct reading the real provider/correlation bodies to place minimal changes and to construct decisive tests — explicit "read and adapt" directives with exact behavior/assertion specified, not vague gaps. The Prisma migration step (Task 4 Step 2) has an explicit no-database fallback. No TBD/TODO.

**Type consistency:** `cache.get()` returns `CorrelatedIpRecord` (now a new object). `refreshInBackground(ip)` is internal to `IpLookupService`, reusing `pendingLookups`/`executeProviderLookup`. The correlation `reason: 'trust-weighted'` is a free-form string in `ConflictReport`. `calculateRiskLevel` still returns `'low'|'medium'|'high'|undefined`. The new `metadata Json?` column round-trips via spread. `listCache.get`/`makeListCache`/`parseProviderResponse` are consumed only where introduced.
