# Backend Reliability — Phase P2 (LLM Enrichment Out-of-Band) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** LLM health can never determine whether a lookup returns. The correlated provider record is delivered immediately; LLM enrichment runs behind a circuit breaker, persists to cache when it lands, and is delivered on the SSE stream as a separate `llm_analysis` event (contract C1).

**Architecture:** Three tasks. (1) gate `analyzeIP` behind a circuit breaker + lower the timeout budget + dedup `performPreAnalysis`. (2) make `IpLookupService.lookup()` return the correlated record immediately and run enrichment fire-and-forget via a new public `enrichWithLLM()`. (3) the SSE route stops re-running `lookup()` — it emits the verdict, then awaits `enrichWithLLM()` and emits a separate `llm_analysis` event (contract C1).

**Tech Stack:** TypeScript ESM, `CircuitBreaker` (existing), vitest.

**Spec:** `docs/superpowers/specs/2026-06-22-backend-reliability-design.md` (§5 P2, contract C1). Issue numbers `#n` reference the spec appendix.

## Global Constraints

- Backend is ESM (`"type": "module"`) — every relative import uses a `.js` extension.
- Immutability: build new objects (spread); never mutate a `CorrelatedIpRecord` in place.
- TDD: failing test first; ≥80% coverage. Backend tests are vitest. Run one file from repo root: `npm --workspace=backend run test -- <path-relative-to-backend>`.
- Prettier: single quotes, semicolons, trailing commas `es5`, 100-char width.
- Conventional commits; NO co-author/attribution trailer.
- **Contract C1 (the point of this phase):** the non-streaming `lookup()` returns the correlated record immediately with `metadata.llmAnalysis` possibly absent; enrichment hydrates the cache asynchronously; the SSE stream delivers a separate `llm_analysis` event after `lookup_complete`. Do NOT block the verdict on the LLM.
- Reuse the existing `CircuitBreaker` (`backend/src/utils/circuit-breaker.ts`): `new CircuitBreaker(name, { failureThreshold, resetTimeoutMs, halfOpenAttempts })`, `.execute(fn)` throws `Error('Circuit breaker OPEN for ...')` when open.
- Current facts (from the P2 code digest): `analyzeIP` checks only `this.enabled`; `callOpenAI`/`callOllama` catch errors and return `null` (they do not throw); `addLLMAnalysis` already does a fire-and-forget `cache.set(...).catch()`; the SSE route re-runs `ipLookupService.lookup(ip, false, true)` to add LLM; `performPreAnalysis(record)` is computed in both `buildAnalysisPrompt` and `parseAnalysisResponse`. `IpLookupService` already exposes `isLlmEnabled()` and `getCached(ip)`.

---

### Task 1: Circuit-break + budget the LLM, dedup pre-analysis (#24, #25, #27)

`analyzeIP` pays the full 30s timeout on every lookup when the LLM is down, and recomputes `performPreAnalysis` twice. Wrap the LLM call in a `CircuitBreaker` so a known-down LLM fails fast, lower the default timeout, and compute pre-analysis once.

**Files:**
- Modify: `backend/src/services/llm-analysis.ts`
- Create: `backend/src/services/__tests__/llm-analysis.test.ts`

**Interfaces:**
- Internal: `analyzeIP` wraps `callLLM` in a `CircuitBreaker`; when the breaker is OPEN it returns `null` immediately (no HTTP wait).
- Changed signatures: `buildAnalysisPrompt(record, preAnalysis)` and `parseAnalysisResponse(response, record, preAnalysis)` accept the pre-computed pre-analysis.

- [ ] **Step 1: Write the failing test (circuit breaker fast-fail)**

Create `backend/src/services/__tests__/llm-analysis.test.ts`. Read the real `llm-analysis.ts` first to confirm the constructor reads env via `getEnvString`/`getEnvBool`/`getEnvNumber` and that the HTTP path uses the global `fetch`. The test stubs `fetch` to always fail, drives `analyzeIP` past the failure threshold, and asserts later calls fast-fail (fetch is no longer called once the breaker opens):

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LLMAnalysisService } from '../llm-analysis.js';
import type { CorrelatedIpRecord } from '@ipintel/shared';

const RECORD = {
  ip: '8.8.8.8',
  metadata: { providers: [], source: 'live' },
} as unknown as CorrelatedIpRecord;

describe('LLMAnalysisService circuit breaker', () => {
  beforeEach(() => {
    process.env.LLM_ENABLED = 'true';
    process.env.LLM_PROVIDER = 'openai';
    process.env.LLM_API_KEY = 'test-key';
    process.env.LLM_CB_FAILURE_THRESHOLD = '2';
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.LLM_ENABLED;
    delete process.env.LLM_PROVIDER;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_CB_FAILURE_THRESHOLD;
  });

  it('opens the breaker after repeated failures and then fast-fails without calling fetch', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('err', { status: 500 }));
    const svc = new LLMAnalysisService();

    // Threshold is 2 → two failing calls open the breaker.
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    const callsAfterOpen = fetchSpy.mock.calls.length;

    // Next call should be short-circuited by the OPEN breaker (no new fetch).
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    expect(fetchSpy.mock.calls.length).toBe(callsAfterOpen);
  });

  it('returns null immediately when disabled', async () => {
    process.env.LLM_ENABLED = 'false';
    const svc = new LLMAnalysisService();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/services/__tests__/llm-analysis.test.ts`
Expected: FAIL — without a breaker, the third call still calls `fetch` (no short-circuit), so `fetch.mock.calls.length` increased.

- [ ] **Step 3: Add the circuit breaker to `LLMAnalysisService`**

In `backend/src/services/llm-analysis.ts`:

Add imports near the top:

```typescript
import { CircuitBreaker } from '../utils/circuit-breaker.js';
```

Add a field and initialize it in the constructor (after `this.timeoutMs = ...`):

```typescript
  private circuitBreaker: CircuitBreaker;
```

```typescript
    this.circuitBreaker = new CircuitBreaker('llm', {
      failureThreshold: getEnvNumber('LLM_CB_FAILURE_THRESHOLD', 3),
      resetTimeoutMs: getEnvNumber('LLM_CB_RESET_TIMEOUT_MS', 30000),
      halfOpenAttempts: 1,
    });
```

Lower the timeout default (budget it relative to the 5s lookup window — a few seconds, not 30):

```typescript
    this.timeoutMs = getEnvNumber('LLM_TIMEOUT_MS', 8000);
```

- [ ] **Step 4: Gate `analyzeIP` through the breaker + dedup pre-analysis**

Replace `analyzeIP` (digest lines 191-209) with:

```typescript
  async analyzeIP(record: CorrelatedIpRecord): Promise<LLMAnalysisResult | null> {
    if (!this.enabled) {
      return null;
    }

    try {
      const preAnalysis = this.performPreAnalysis(record);
      const prompt = this.buildAnalysisPrompt(record, preAnalysis);

      // The breaker short-circuits (throws) when OPEN, so a known-down LLM
      // returns null instantly instead of paying the full timeout.
      const response = await this.circuitBreaker.execute(async () => {
        const content = await this.callLLM(prompt);
        if (content === null) {
          throw new Error('LLM call returned no content');
        }
        return content;
      });

      return this.parseAnalysisResponse(response, record, preAnalysis);
    } catch (error) {
      logger.warn({ error }, 'LLM analysis unavailable, continuing without');
      return null;
    }
  }
```

Update `buildAnalysisPrompt` to accept the pre-computed pre-analysis instead of computing it internally. Change its signature and remove the internal `const preAnalysis = this.performPreAnalysis(record);` line (digest line 311):

```typescript
  private buildAnalysisPrompt(
    record: CorrelatedIpRecord,
    preAnalysis: ReturnType<LLMAnalysisService['performPreAnalysis']>
  ): string {
    const dataPoints = this.collectDataPoints(record);
    const threatIntel = this.extractThreatIntelligence(record);
    const attackContext = this.extractAttackContext(record);
    // preAnalysis is now passed in (computed once in analyzeIP)
    // ... rest of the existing body unchanged, using `preAnalysis`
  }
```

Update `parseAnalysisResponse` likewise — change its signature to accept `preAnalysis` and remove the internal `const preAnalysis = this.performPreAnalysis(record);` (digest line 1068):

```typescript
  private parseAnalysisResponse(
    response: string,
    record: CorrelatedIpRecord,
    preAnalysis: ReturnType<LLMAnalysisService['performPreAnalysis']>
  ): LLMAnalysisResult {
    // preAnalysis passed in (no recompute)
    // ... rest of the existing body unchanged, using `preAnalysis`
  }
```

> If `performPreAnalysis`'s return type is awkward to reference via `ReturnType<...>`, give it a named return type/interface and use that for the parameter. Read the real method to pick the cleanest form.

- [ ] **Step 5: Run it (GREEN)**

Run: `npm --workspace=backend run test -- src/services/__tests__/llm-analysis.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Full suite + type-check**

Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS (the existing `llm-model.test.ts` and `ip-lookup.test.ts` are unaffected — they mock `LLMAnalysisService`).

- [ ] **Step 7: Commit**

```bash
git add backend/src/services/llm-analysis.ts backend/src/services/__tests__/llm-analysis.test.ts
git commit -m "fix: circuit-break and budget LLM analysis; compute pre-analysis once"
```

> **Follow-up (tracked, not this task):** #29 (a single bounded retry on 429/5xx inside the LLM call). The circuit breaker already prevents hammering a down LLM, so a per-call retry is marginal; record it in the ledger as a deferred P2 item.

---

### Task 2: `lookup()` returns immediately; enrichment is fire-and-forget (#14, #23, #26)

`lookup()` awaits `addLLMAnalysis` in three places, so the verdict waits for the LLM. Replace `addLLMAnalysis` with a public `enrichWithLLM()` that runs analysis + persists to cache, and call it fire-and-forget so the correlated record returns immediately. A later cache hit returns the enriched record (contract C1).

**Files:**
- Modify: `backend/src/services/ip-lookup.ts`
- Modify: `backend/src/services/__tests__/ip-lookup.test.ts` (update the LLM tests to the async contract)

**Interfaces:**
- Produces: `public async enrichWithLLM(record: CorrelatedIpRecord): Promise<CorrelatedIpRecord | null>` — runs `analyzeIP`, persists the enriched record to cache, returns the enriched record (or `null` if no analysis). Consumed by `lookup()` (fire-and-forget) and the SSE route (awaited, Task 3).
- Changed behavior: `lookup()` no longer blocks on LLM; `metadata.llmAnalysis` may be absent on the immediately-returned record.

- [ ] **Step 1: Update the existing LLM tests to the async contract (RED)**

In `backend/src/services/__tests__/ip-lookup.test.ts`, change the three synchronous-LLM expectations to the async contract. Replace the live-path test (digest lines 323-342) body's assertions with:

```typescript
  it('returns the correlated record immediately and enriches with LLM in the background', async () => {
    mockCacheGet.mockResolvedValue(null);
    mockDbGetIpRecord.mockResolvedValue(null);
    mockQueryAll.mockResolvedValue([createProviderResult({ provider: 'ip-api.com' })]);
    const correlatedRecord = createMockRecord('8.8.8.8');
    mockCorrelate.mockReturnValue(correlatedRecord);
    mockAnalyzeIP.mockResolvedValue({ summary: 'Live LLM analysis' });

    const result = await service.lookup('8.8.8.8', false, true);

    // Verdict returns WITHOUT waiting for the LLM.
    expect(result.metadata.llmAnalysis).toBeUndefined();
    // Enrichment was triggered against the correlated record.
    expect(mockAnalyzeIP).toHaveBeenCalledWith(correlatedRecord);

    // Let the fire-and-forget enrichment settle, then the cache was updated with the analysis.
    await vi.waitFor(() =>
      expect(mockCacheSet).toHaveBeenCalledWith(
        '8.8.8.8',
        expect.objectContaining({
          metadata: expect.objectContaining({ llmAnalysis: { summary: 'Live LLM analysis' } }),
        })
      )
    );
  });
```

Update the cache-hit LLM test (digest lines 206-218) similarly: the returned `result` is the cached record (no `llmAnalysis` yet), `mockAnalyzeIP` is called with the cached record, and `mockCacheSet` is eventually called with the enriched record. Update the DB-hit test (digest lines 265-290) the same way. The "skip when includeLLMAnalysis is false" and "graceful handle LLM failure" tests stay valid (assert `result.metadata.llmAnalysis` undefined and `analyzeIP` not called / its rejection doesn't break the response). Ensure `vi` is imported.

- [ ] **Step 2: Run them (RED)**

Run: `npm --workspace=backend run test -- src/services/__tests__/ip-lookup.test.ts`
Expected: FAIL — today `lookup()` returns the record with `llmAnalysis` populated synchronously, so `expect(result.metadata.llmAnalysis).toBeUndefined()` fails.

- [ ] **Step 3: Add `enrichWithLLM` and remove `addLLMAnalysis`**

In `backend/src/services/ip-lookup.ts`, replace `addLLMAnalysis` (digest lines 184-205) with a public `enrichWithLLM`:

```typescript
  /**
   * Run LLM analysis for a record and persist the enriched copy to cache.
   * Returns the enriched record, or null if no analysis was produced.
   * Safe to call fire-and-forget (analyzeIP degrades to null on failure).
   */
  async enrichWithLLM(record: CorrelatedIpRecord): Promise<CorrelatedIpRecord | null> {
    if (!this.llmEnabled) {
      return null;
    }
    const analysis = await this.llmAnalysis.analyzeIP(record);
    if (!analysis) {
      return null;
    }
    const enriched: CorrelatedIpRecord = {
      ...record,
      metadata: {
        ...record.metadata,
        llmAnalysis: analysis as unknown as LLMAnalysis,
      },
    };
    await this.cache.set(record.ip, enriched).catch((err) => {
      logger.warn({ err, ip: record.ip }, 'Failed to cache LLM-enriched record');
    });
    return enriched;
  }
```

- [ ] **Step 4: Make the three call sites fire-and-forget**

Cache-HIT branch (digest lines 84-88) — return the cached record immediately, enrich in the background:

```typescript
        if (includeLLMAnalysis && this.llmEnabled && !cached.metadata?.llmAnalysis) {
          void this.enrichWithLLM(cached).catch((err) =>
            logger.warn({ err, ip }, 'Background LLM enrichment failed')
          );
        }
        return cached;
```

DB-HIT branch (digest lines 97-105) — cache + return the DB record, enrich in the background:

```typescript
        // Populate cache from database, return immediately, enrich async.
        await this.cache.set(ip, dbRecord);
        if (includeLLMAnalysis && this.llmEnabled) {
          void this.enrichWithLLM(dbRecord).catch((err) =>
            logger.warn({ err, ip }, 'Background LLM enrichment failed')
          );
        }
        return dbRecord;
```

Live path in `executeProviderLookup` (digest lines 165-178) — remove the `await this.addLLMAnalysis(...)`; save the base record, return it, enrich in the background:

```typescript
    // Save the provider-only verdict to cache and DB immediately.
    await Promise.all([
      this.cache.set(ip, correlatedRecord),
      this.database.saveIpRecord(correlatedRecord),
    ]);

    // Enrich with LLM out-of-band (does not block the verdict).
    if (includeLLMAnalysis && this.llmEnabled) {
      void this.enrichWithLLM(correlatedRecord).catch((err) =>
        logger.warn({ err, ip }, 'Background LLM enrichment failed')
      );
    }

    logger.info({ ip, providers: successfulResults.length }, 'Live lookup completed');
    return correlatedRecord;
```

Change the `let correlatedRecord` to `const` since LLM no longer reassigns it.

- [ ] **Step 5: Run the ip-lookup tests (GREEN)**

Run: `npm --workspace=backend run test -- src/services/__tests__/ip-lookup.test.ts`
Expected: PASS — the updated async tests and the unchanged ones.

- [ ] **Step 6: Full suite + type-check**

Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS. If `backend/src/routes/__tests__/lookup.test.ts` asserted that the REST `/lookup` response contains `llmAnalysis`, update it to the async contract (the REST verdict no longer carries LLM synchronously) — note any such change in your report.

- [ ] **Step 7: Commit**

```bash
git add backend/src/services/ip-lookup.ts backend/src/services/__tests__/ip-lookup.test.ts
git commit -m "fix: return lookup verdict immediately; enrich with LLM out-of-band"
```

---

### Task 3: SSE route emits `llm_analysis` separately instead of re-running `lookup()` (#26, contract C1)

The streaming route emits `correlation_complete` with provider data, then **re-runs `ipLookupService.lookup(ip, false, true)`** to add LLM and blocks `lookup_complete` on it. Replace that with: deliver the verdict, then await `enrichWithLLM(correlatedRecord)` and emit a separate `llm_analysis` event.

**Files:**
- Modify: `backend/src/routes/streaming-lookup.ts`
- Create: `backend/src/routes/__tests__/streaming-lookup.test.ts`

**Interfaces:**
- Consumes: `ipLookupService.enrichWithLLM(record)` (Task 2), `isLlmEnabled()`, `getCached(ip)` (existing).
- New SSE event: `llm_analysis` carrying `{ data: <LLMAnalysis | null> }` after `lookup_complete`.

- [ ] **Step 1: Write the failing test**

Create `backend/src/routes/__tests__/streaming-lookup.test.ts`. Read the real route first to see how it is registered and which `ipLookupService` methods it calls. Build a Fastify app with the streaming route registered and a mocked `ipLookupService`, drive a request through `app.inject`, and assert the SSE payload contains a `lookup_complete` event followed by a distinct `llm_analysis` event, and that `ipLookupService.lookup` was NOT called a second time for LLM. If `reply.hijack()` + `raw.write` makes `app.inject` unable to capture the stream in this harness, instead assert the behavior by spying on the service methods: `enrichWithLLM` is called with the correlated record and `lookup` is not re-invoked with `(ip, false, true)`. Choose whichever harness actually observes the behavior and note your choice.

```typescript
import { describe, it, expect, vi } from 'vitest';
// Construct the route with a mocked ipLookupService whose queryAll/correlate/getCached
// produce a known correlated record and whose enrichWithLLM resolves to an enriched copy.
// Assert: the emitted event sequence includes 'lookup_complete' then 'llm_analysis',
// and ipLookupService.lookup is never called for the LLM step (enrichWithLLM is used instead).
```

> This is the hardest test in the plan; a behavioral assertion (enrichWithLLM called, lookup not re-run, llm_analysis emitted) is acceptable if full SSE-stream capture is impractical in the harness. Do NOT write a test that asserts nothing.

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/routes/__tests__/streaming-lookup.test.ts`
Expected: FAIL — today the route re-runs `lookup()` and emits LLM inside `lookup_complete`; there is no `llm_analysis` event.

- [ ] **Step 3: Live path — emit verdict, then enrich, then `llm_analysis`**

In `backend/src/routes/streaming-lookup.ts`, replace the live-path LLM block (digest lines 198-225) with:

```typescript
      // Deliver the provider-only verdict immediately.
      sendEvent({ event: 'lookup_complete', data: correlatedRecord });

      // Enrich with LLM out-of-band and deliver as a separate event (contract C1).
      if (includeLLMAnalysis && ipLookupService.isLlmEnabled()) {
        sendEvent({ event: 'llm_start' });
        const enriched = await ipLookupService.enrichWithLLM(correlatedRecord);
        sendEvent({ event: 'llm_analysis', data: enriched?.metadata?.llmAnalysis ?? null });
      }
```

(Leave the existing `done`/`raw.end()`/`reply.hijack()` teardown as-is after this block.)

- [ ] **Step 4: Cache-hit path — same split**

Replace the cache-hit LLM block (digest lines 100-116) so it emits the cached verdict immediately, then enriches as a separate event:

```typescript
      if (!forceRefresh) {
        const cached = await ipLookupService.getCached(ip);
        if (cached) {
          sendEvent({ event: 'lookup_complete', data: cached, cached: true });
          if (
            includeLLMAnalysis &&
            ipLookupService.isLlmEnabled() &&
            !cached.metadata?.llmAnalysis
          ) {
            sendEvent({ event: 'llm_start' });
            const enriched = await ipLookupService.enrichWithLLM(cached);
            sendEvent({ event: 'llm_analysis', data: enriched?.metadata?.llmAnalysis ?? null });
          }
          raw.end();
          return reply.hijack();
        }
      }
```

- [ ] **Step 5: Run it (GREEN)**

Run: `npm --workspace=backend run test -- src/routes/__tests__/streaming-lookup.test.ts`
Expected: PASS.

- [ ] **Step 6: Full suite + type-check + lint**

Run: `npm --workspace=backend run type-check && npm --workspace=backend run test && npm --workspace=backend run lint`
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/src/routes/streaming-lookup.ts backend/src/routes/__tests__/streaming-lookup.test.ts
git commit -m "feat(sse): deliver LLM analysis as a separate async llm_analysis event"
```

---

### Final P2 verification

- [ ] **Full suite + type-check + lint**

Run: `npm --workspace=backend run test && npm --workspace=backend run type-check && npm --workspace=backend run lint`
Expected: all green.

- [ ] **Confirm the invariant**

A down LLM (breaker OPEN) no longer delays any verdict: `lookup()` returns the correlated record immediately and the SSE stream emits `lookup_complete` before `llm_analysis`. Asserted by Task 1 (breaker fast-fail), Task 2 (verdict returns before enrichment settles), and Task 3 (event ordering).

---

## Self-Review

**Spec coverage (P2):** #14/#23 → Task 2 (verdict returns immediately, enrichment fire-and-forget); #26 → Task 2 (cache-hit no longer re-runs `lookup()`) + Task 3 (SSE enriches in place); #24 → Task 1 (timeout lowered to 8s, budgeted); #25 → Task 1 (circuit breaker is the availability gate — known-down LLM fast-fails); #27 → Task 1 (pre-analysis computed once); contract C1 → Task 3 (`llm_analysis` SSE event). #29 (LLM bounded retry) is an explicit tracked follow-up — the breaker already prevents hammering.

**Placeholder scan:** Code steps show real code or the exact edit against named digest line ranges; the two long LLM methods (`buildAnalysisPrompt`/`parseAnalysisResponse`) are edited by signature + removal of the duplicate `performPreAnalysis` call, with the body explicitly "unchanged, using `preAnalysis`". The SSE test is flagged as the hard one with acceptable behavioral-assertion fallback — not a license to assert nothing.

**Type consistency:** `enrichWithLLM(record): Promise<CorrelatedIpRecord | null>` (Task 2) is the method the SSE route awaits (Task 3) and `lookup()` fires-and-forgets. `analyzeIP` still returns `LLMAnalysisResult | null` (Task 1) and is consumed by `enrichWithLLM`. `buildAnalysisPrompt(record, preAnalysis)` / `parseAnalysisResponse(response, record, preAnalysis)` signatures match their single call site in `analyzeIP`. The `llm_analysis` event payload is `LLMAnalysis | null` (`metadata.llmAnalysis` shape from shared).
