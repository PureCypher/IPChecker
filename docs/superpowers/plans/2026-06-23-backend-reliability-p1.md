# Backend Reliability — Phase P1 (Provider Fan-Out Reliability) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the provider fan-out honor a real time budget and stop self-inflicted rate-limit bans: no single provider can exceed the global window, timed-out providers are distinctly marked, all providers actually run concurrently, and non-retryable HTTP errors are never retried.

**Architecture:** Four independent tasks. (1) add a `timedOut` flag to the shared `ProviderResult` (contract change C3). (2) typed retryable-error classification in `retry()` driven by a new `ProviderHttpError`. (3) per-request concurrency limiter + raised default so ~22 providers stop serializing into ~6 waves. (4) per-provider deadline race in `queryAll` that marks stragglers `timedOut`. Builds on P0's abort-aware `sleep`.

**Tech Stack:** TypeScript ESM, Zod (shared schemas), `p-limit`, vitest.

**Spec:** `docs/superpowers/specs/2026-06-22-backend-reliability-design.md` (§5 P1, contract C3). Issue numbers `#n` reference the spec appendix.

## Global Constraints

- Backend is ESM (`"type": "module"`) — every relative import uses a `.js` extension.
- `shared/` is the source of truth for types; change the Zod schema there, then rebuild shared (`npm run build --workspace=shared` or `npm run build`) before backend consumes it.
- Immutability: build new objects; never mutate `ProviderResult`s in place.
- TDD: failing test first; ≥80% coverage. Backend tests are vitest. Run one file from repo root: `npm --workspace=backend run test -- <path-relative-to-backend>`.
- Prettier: single quotes, semicolons, trailing commas `es5`, 100-char width.
- Conventional commits; NO co-author/attribution trailer.
- Provider worst case must fit the global window. Defaults today: `LOOKUP_GLOBAL_TIMEOUT_MS=5000`, `PROVIDER_TIMEOUT_MS=3000`, `PROVIDER_RETRIES=2`, `PROVIDER_RETRY_DELAY_MS=500`, `PROVIDER_CONCURRENCY=4`.
- `ProviderResult` (shared) today: `{ provider, success, latencyMs, error?, ...normalized fields }`. `BaseProvider.lookup(ip, signal)` catches all errors → `{ success:false, error }` and never throws. `queryAll` runs each `provider.lookup` through a shared `pLimit` and `Promise.allSettled`.

---

### Task 1: Add `timedOut` to `ProviderResult` (contract C3)

A provider that exceeds its deadline is semantically different from one that errored. Add an optional `timedOut` flag so the correlation layer and UI (Track B) can distinguish a timeout chip from a failure chip.

**Files:**
- Modify: `shared/src/types.ts` (the `ProviderResultSchema`, ~lines 20-54)
- Test: `shared/src/types.test.ts` (create if absent; otherwise add to it)

**Interfaces:**
- Produces: `ProviderResult.timedOut?: boolean` — optional; absent/false means not a timeout.

- [ ] **Step 1: Locate the test file**

Run: `ls shared/src/*.test.ts 2>/dev/null || echo NONE`
If a `shared/src/types.test.ts` exists, add to it; if `NONE`, create it with the import below.

- [ ] **Step 2: Write the failing test**

In `shared/src/types.test.ts` (create with this content if it does not exist):

```typescript
import { describe, it, expect } from 'vitest';
import { ProviderResultSchema } from './types.js';

describe('ProviderResultSchema timedOut', () => {
  it('accepts a timedOut provider result', () => {
    const parsed = ProviderResultSchema.parse({
      provider: 'slow.example',
      success: false,
      latencyMs: 5000,
      timedOut: true,
    });
    expect(parsed.timedOut).toBe(true);
  });

  it('treats timedOut as optional (absent is valid)', () => {
    const parsed = ProviderResultSchema.parse({
      provider: 'ip-api.com',
      success: true,
      latencyMs: 42,
    });
    expect(parsed.timedOut).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm --workspace=shared run test -- src/types.test.ts` (if shared has no `test` script, run `npx vitest run shared/src/types.test.ts` from repo root)
Expected: FAIL — `timedOut` is stripped/undefined on the first assertion (Zod ignores unknown keys), so `expect(true)` fails.

- [ ] **Step 4: Add the field**

In `shared/src/types.ts`, inside `ProviderResultSchema`, add directly under the `error` line:

```typescript
  error: z.string().optional(),
  timedOut: z.boolean().optional(),
```

- [ ] **Step 5: Rebuild shared and run the test**

Run: `npm run build --workspace=shared`
Expected: builds clean.
Run: `npm --workspace=shared run test -- src/types.test.ts` (or the `npx vitest run` form)
Expected: PASS (2 tests).

- [ ] **Step 6: Verify backend still type-checks against the new shared type**

Run: `npm --workspace=backend run type-check`
Expected: no errors (adding an optional field is backward compatible).

- [ ] **Step 7: Commit**

```bash
git add shared/src/types.ts shared/src/types.test.ts
git commit -m "feat(shared): add optional timedOut flag to ProviderResult (contract C3)"
```

> Check `git status` first: if `shared/dist` is tracked (not git-ignored), add the rebuilt `shared/dist` too so the backend build sees the new field.

---

### Task 2: Typed retryable-error classification in `retry()` (#1)

Today `retry()` retries **every** thrown error — including permanent 401/403/404/422 and 429 rate-limits — accelerating bans on low-quota providers (CrowdSec 50/day, Pulsedive 30/day, VirusTotal 4/min). Introduce a `ProviderHttpError` carrying the HTTP status (and parsed `Retry-After`), give `retry()` an `isRetryable` predicate and Retry-After honoring, and convert the rate-limited providers' throw sites. Providers that still throw plain `Error` keep today's behavior (treated as retryable) — safe; the remaining-provider conversion is tracked as a follow-up.

**Files:**
- Create: `backend/src/providers/provider-error.ts`
- Create: `backend/src/providers/provider-error.test.ts`
- Modify: `backend/src/utils/helpers.ts` (`retry()`)
- Modify: `backend/src/utils/helpers.test.ts` (retry classification tests)
- Modify: `backend/src/providers/base-provider.ts` (pass `isRetryable` into `retry`)
- Modify: `backend/src/providers/abuseipdb.ts`, `shodan.ts`, `virustotal.ts` (throw `ProviderHttpError`)

**Interfaces:**
- Produces: `class ProviderHttpError extends Error { readonly status: number; readonly retryAfterMs?: number; get retryable(): boolean }`
- Produces: `isRetryableStatus(status: number): boolean` — false for 400/401/403/404/405/410/422; true for 408/425/429 and all 5xx.
- Produces: `retry(fn, { retries, delayMs, maxDelayMs?, signal?, isRetryable? })` — when `isRetryable(error)` returns false, throw immediately without retrying; when the caught error carries `retryAfterMs`, use it as the next delay (capped at `maxDelayMs`).

- [ ] **Step 1: Write the failing test for `ProviderHttpError`**

Create `backend/src/providers/provider-error.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { ProviderHttpError, isRetryableStatus } from './provider-error.js';

describe('isRetryableStatus', () => {
  it('does not retry permanent client errors', () => {
    for (const s of [400, 401, 403, 404, 405, 410, 422]) {
      expect(isRetryableStatus(s)).toBe(false);
    }
  });
  it('retries throttling and transient server errors', () => {
    for (const s of [408, 425, 429, 500, 502, 503, 504]) {
      expect(isRetryableStatus(s)).toBe(true);
    }
  });
});

describe('ProviderHttpError', () => {
  it('carries status and parsed retry-after seconds as ms', () => {
    const err = new ProviderHttpError('rate limited', 429, '2');
    expect(err.status).toBe(429);
    expect(err.retryAfterMs).toBe(2000);
    expect(err.retryable).toBe(true);
    expect(err).toBeInstanceOf(Error);
  });
  it('leaves retryAfterMs undefined when no header given and is non-retryable for 401', () => {
    const err = new ProviderHttpError('bad', 401);
    expect(err.retryAfterMs).toBeUndefined();
    expect(err.retryable).toBe(false);
  });
});
```

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/providers/provider-error.test.ts`
Expected: FAIL — `Failed to resolve import './provider-error.js'`.

- [ ] **Step 3: Implement `ProviderHttpError`**

Create `backend/src/providers/provider-error.ts`:

```typescript
/** HTTP statuses that are worth retrying. Everything else is permanent. */
const RETRYABLE_STATUSES = new Set([408, 425, 429]);

export function isRetryableStatus(status: number): boolean {
  return status >= 500 || RETRYABLE_STATUSES.has(status);
}

/**
 * Error carrying the upstream HTTP status (and parsed Retry-After) so retry()
 * can decide whether to retry and how long to wait.
 */
export class ProviderHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(message: string, status: number, retryAfterHeader?: string | null) {
    super(message);
    this.name = 'ProviderHttpError';
    this.status = status;
    const seconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    this.retryAfterMs = Number.isFinite(seconds) ? seconds * 1000 : undefined;
  }

  get retryable(): boolean {
    return isRetryableStatus(this.status);
  }
}
```

- [ ] **Step 4: Run it (GREEN)**

Run: `npm --workspace=backend run test -- src/providers/provider-error.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Write the failing tests for `retry()` classification**

In `backend/src/utils/helpers.test.ts`, inside `describe('retry', ...)`, add:

```typescript
    it('does not retry when isRetryable returns false', async () => {
      const err = Object.assign(new Error('permanent'), { retryable: false });
      const fn = vi.fn().mockRejectedValue(err);
      await expect(
        retry(fn, { retries: 3, delayMs: 10, isRetryable: (e) => (e as any).retryable === true })
      ).rejects.toThrow('permanent');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('still retries when isRetryable returns true', async () => {
      const err = Object.assign(new Error('transient'), { retryable: true });
      const fn = vi.fn().mockRejectedValueOnce(err).mockResolvedValue('ok');
      const result = await retry(fn, {
        retries: 3,
        delayMs: 10,
        isRetryable: (e) => (e as any).retryable === true,
      });
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('uses error.retryAfterMs for the backoff delay when present', async () => {
      const err = Object.assign(new Error('throttled'), { retryable: true, retryAfterMs: 40 });
      const fn = vi.fn().mockRejectedValueOnce(err).mockResolvedValue('ok');
      const start = Date.now();
      await retry(fn, {
        retries: 2,
        delayMs: 5000, // exponential would be ~5s; retryAfterMs (40ms) must win
        isRetryable: (e) => (e as any).retryable === true,
      });
      expect(Date.now() - start).toBeLessThan(1000);
    });
```

- [ ] **Step 6: Run them (RED)**

Run: `npm --workspace=backend run test -- src/utils/helpers.test.ts -t "isRetryable"`
Expected: FAIL — `retry` ignores `isRetryable`/`retryAfterMs` (retries anyway; delay is the full 5s).

- [ ] **Step 7: Extend `retry()`**

In `backend/src/utils/helpers.ts`, replace the `retry()` function (the `export async function retry<T>` block) with:

```typescript
export async function retry<T>(
  fn: () => Promise<T>,
  options: {
    retries: number;
    delayMs: number;
    maxDelayMs?: number;
    signal?: AbortSignal;
    isRetryable?: (error: unknown) => boolean;
  }
): Promise<T> {
  const { retries, delayMs, maxDelayMs = 10000, signal, isRetryable } = options;
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) {
      throw new Error('Aborted');
    }

    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      // Bail immediately on errors classified as non-retryable.
      if (isRetryable && !isRetryable(error)) {
        throw lastError;
      }

      if (attempt < retries) {
        // Honor an upstream Retry-After if the error carries one; else exponential backoff with jitter.
        const retryAfterMs = (error as { retryAfterMs?: number })?.retryAfterMs;
        const delay =
          typeof retryAfterMs === 'number' && retryAfterMs >= 0
            ? Math.min(retryAfterMs, maxDelayMs)
            : Math.min(delayMs * Math.pow(2, attempt) + Math.random() * 1000, maxDelayMs);
        await sleep(delay, signal);
      }
    }
  }

  throw lastError;
}
```

- [ ] **Step 8: Run the retry tests (GREEN)**

Run: `npm --workspace=backend run test -- src/utils/helpers.test.ts`
Expected: PASS (existing + 3 new; the abort tests from P0 still pass).

- [ ] **Step 9: Wire `BaseProvider` to classify**

In `backend/src/providers/base-provider.ts`, add the import:

```typescript
import { ProviderHttpError } from './provider-error.js';
```

In `lookup()`, pass `isRetryable` into the `retry(...)` call (the options object: `{ retries, delayMs, signal }`):

```typescript
        return await retry(
          () => this.performLookup(ip, signal),
          {
            retries: this.config.retries,
            delayMs: this.config.retryDelayMs,
            signal,
            // Plain errors (no ProviderHttpError) default to retryable, preserving prior behavior.
            isRetryable: (error) =>
              error instanceof ProviderHttpError ? error.retryable : true,
          }
        );
```

- [ ] **Step 10: Convert the rate-limited providers' throw sites**

In `backend/src/providers/abuseipdb.ts`, add at top: `import { ProviderHttpError } from './provider-error.js';` Replace the `if (!response.ok) { ... }` block (the 429/422/generic throws) with a single typed throw:

```typescript
    if (!response.ok) {
      throw new ProviderHttpError(
        `AbuseIPDB returned ${response.status}: ${response.statusText}`,
        response.status,
        response.headers.get('retry-after')
      );
    }
```

Apply the same pattern (import + collapse the manual status branches into one `ProviderHttpError` throw, preserving genuine non-error early-returns) in:
- `backend/src/providers/shodan.ts` — KEEP `if (response.status === 404) return {};`; replace the remaining 401/429/generic throws with one `ProviderHttpError` throw as above.
- `backend/src/providers/virustotal.ts` — replace the 401/404/429/generic throws with one `ProviderHttpError` throw (VirusTotal's 404 is a real not-found error and stays in the thrown `ProviderHttpError(..., 404, ...)`, which `isRetryableStatus` correctly classifies as non-retryable).

> The `if (!this.config.apiKey) throw new Error('... API key is required')` guards at the top of each `performLookup` stay as plain `Error` — they are config errors (no HTTP call yet) and the missing-key path disables the provider anyway.

- [ ] **Step 11: Full backend suite + type-check**

Run: `npm --workspace=backend run type-check`
Expected: no errors.
Run: `npm --workspace=backend run test`
Expected: all PASS (no regression in existing provider/integration tests).

- [ ] **Step 12: Commit**

```bash
git add backend/src/providers/provider-error.ts backend/src/providers/provider-error.test.ts backend/src/utils/helpers.ts backend/src/utils/helpers.test.ts backend/src/providers/base-provider.ts backend/src/providers/abuseipdb.ts backend/src/providers/shodan.ts backend/src/providers/virustotal.ts
git commit -m "fix: classify retryable provider errors; never retry permanent 4xx, honor Retry-After"
```

> **Follow-up (tracked, not this task):** convert the remaining ~19 providers' `!response.ok` throws to `ProviderHttpError`. Until then they default to retryable (today's behavior) — safe, just not yet protected. Record this in the ledger so the final P1 review can confirm the scoping is intentional.

---

### Task 3: Per-request concurrency limiter + raise default (#12, #13)

`ProviderManager` shares ONE `pLimit(4)` instance across all requests AND both `queryAll` callers, so ~22 providers serialize into ~6 waves and two concurrent lookups halve each other's throughput. Create a fresh limiter per `queryAll` call and raise the default so the independent network-bound calls actually run concurrently.

**Files:**
- Modify: `backend/src/providers/provider-manager.ts` (remove the shared `limiter` field; create per-call; default concurrency)
- Modify: `backend/src/config/env.ts` (raise `PROVIDER_CONCURRENCY` default)
- Create: `backend/src/providers/provider-manager.test.ts`

**Interfaces:**
- Consumes: `queryAll(ip, globalTimeoutMs?, onProgress?)` signature unchanged.
- Internal: `pLimit` is created inside `queryAll` with `getEnvNumber('PROVIDER_CONCURRENCY', 16)`.

- [ ] **Step 1: Write the failing test (concurrency)**

Create `backend/src/providers/provider-manager.test.ts`:

```typescript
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
    process.env.PROVIDER_CONCURRENCY = '16';
    pm = new ProviderManager();
  });
  afterEach(() => {
    delete process.env.PROVIDER_CONCURRENCY;
  });

  it('runs more than 4 providers concurrently (no longer capped at the old default)', async () => {
    const active = { now: 0, max: 0 };
    const fakes = Array.from({ length: 10 }, (_, i) => makeFakeProvider(`p${i}`, active));
    (pm as unknown as { providers: unknown[] }).providers = fakes;

    await pm.queryAll('8.8.8.8', 5000);

    expect(active.max).toBeGreaterThan(4);
  });
});
```

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/providers/provider-manager.test.ts`
Expected: FAIL — with the shared `pLimit(4)`, `active.max` is at most 4.

- [ ] **Step 3: Per-request limiter**

In `backend/src/providers/provider-manager.ts`, remove the shared limiter field and its constructor init. The class header becomes:

```typescript
export class ProviderManager {
  private providers: Provider[] = [];

  constructor() {
    this.initializeProviders();
  }
```

In `queryAll`, create the limiter at the top of the method (replacing every use of `this.limiter` with the local `limiter`):

```typescript
  async queryAll(
    ip: string,
    globalTimeoutMs = 5000,
    onProgress?: (event: {
      provider: string;
      success: boolean;
      index: number;
      total: number;
      result: ProviderResult;
    }) => void
  ): Promise<ProviderResult[]> {
    // Per-request limiter so concurrent lookups don't share slots and ~22
    // independent network-bound providers don't serialize into waves.
    const limiter = pLimit(getEnvNumber('PROVIDER_CONCURRENCY', 16));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), globalTimeoutMs);
```

Then in the `this.providers.map((provider) => this.limiter(async () => {...}))` change `this.limiter(` to `limiter(`. Confirm `pLimit` (from `p-limit`) and `getEnvNumber` (from `../utils/helpers.js`) are imported (they are).

- [ ] **Step 4: Raise the default**

In `backend/src/config/env.ts`, change the `providerConcurrency` default from `4` to `16`:

```typescript
  providerConcurrency:   getEnvNumber('PROVIDER_CONCURRENCY', 16),
```

- [ ] **Step 5: Run it (GREEN)**

Run: `npm --workspace=backend run test -- src/providers/provider-manager.test.ts`
Expected: PASS — `active.max > 4`.

- [ ] **Step 6: Full suite + type-check**

Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/src/providers/provider-manager.ts backend/src/config/env.ts backend/src/providers/provider-manager.test.ts
git commit -m "perf: per-request provider limiter and raise concurrency so providers run in parallel"
```

---

### Task 4: Per-provider deadline race that marks stragglers `timedOut` (#11, #3)

Even with concurrency fixed, a single hung provider should resolve as a clean `timedOut` result rather than ride the global abort as a generic error. Race each provider against a per-provider deadline (sized to the global window) and mark any provider not settled by the deadline with `timedOut: true`. This also makes the `+2000ms` slow-provider timeouts (#3) harmless — the race caps them regardless of their configured timeout.

**Files:**
- Modify: `backend/src/providers/provider-manager.ts` (`queryAll` — wrap each provider lookup in a deadline race)
- Modify: `backend/src/providers/provider-manager.test.ts` (add a timedOut test)

**Interfaces:**
- Consumes: `ProviderResult.timedOut` (Task 1), the per-request `limiter` (Task 3).
- Internal: `private lookupWithDeadline(provider, ip, signal, deadlineMs): Promise<ProviderResult>`.

- [ ] **Step 1: Write the failing test (timedOut marking)**

In `backend/src/providers/provider-manager.test.ts`, add a new `describe`:

```typescript
describe('ProviderManager.queryAll deadlines', () => {
  let pm: ProviderManager;
  beforeEach(() => {
    process.env.PROVIDER_CONCURRENCY = '16';
    pm = new ProviderManager();
  });
  afterEach(() => {
    delete process.env.PROVIDER_CONCURRENCY;
  });

  it('marks a provider that exceeds the deadline as timedOut without failing the rest', async () => {
    const fast = {
      config: { name: 'fast' },
      isEnabled: () => true,
      lookup: async (): Promise<ProviderResult> => ({
        provider: 'fast',
        success: true,
        latencyMs: 5,
      }),
    };
    const hang = {
      config: { name: 'hang' },
      isEnabled: () => true,
      // Resolves only when the global abort fires; the per-provider deadline should win first.
      lookup: (_ip: string, signal: AbortSignal) =>
        new Promise<ProviderResult>((resolve) => {
          signal.addEventListener('abort', () =>
            resolve({ provider: 'hang', success: false, latencyMs: 0, error: 'aborted' })
          );
        }),
    };
    (pm as unknown as { providers: unknown[] }).providers = [fast, hang];

    const results = await pm.queryAll('8.8.8.8', 100); // 100ms global budget

    const byName = Object.fromEntries(results.map((r) => [r.provider, r]));
    expect(byName.fast.success).toBe(true);
    expect(byName.hang.timedOut).toBe(true);
    expect(byName.hang.success).toBe(false);
  });
});
```

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/providers/provider-manager.test.ts -t "timedOut"`
Expected: FAIL — `byName.hang.timedOut` is `undefined` (the hung provider currently resolves via the global abort as a plain error, not marked timedOut).

- [ ] **Step 3: Add the per-provider deadline race**

In `backend/src/providers/provider-manager.ts`, add a private helper method to the class:

```typescript
  /**
   * Race a provider lookup against a per-provider deadline. If the deadline
   * wins, return a clean timedOut result. The shared global AbortController
   * still cancels the in-flight work.
   */
  private async lookupWithDeadline(
    provider: Provider,
    ip: string,
    signal: AbortSignal,
    deadlineMs: number
  ): Promise<ProviderResult> {
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<ProviderResult>((resolve) => {
      timer = setTimeout(
        () =>
          resolve({
            provider: provider.config.name,
            success: false,
            latencyMs: deadlineMs,
            timedOut: true,
            error: 'Provider exceeded deadline',
          }),
        deadlineMs
      );
    });
    try {
      return await Promise.race([provider.lookup(ip, signal), deadline]);
    } finally {
      clearTimeout(timer!);
    }
  }
```

Then in `queryAll`, replace the single `const result = await provider.lookup(ip, controller.signal);` line inside the `limiter(async () => { ... })` body with the deadline-raced call. The body becomes:

```typescript
    const promises = this.providers.map((provider) =>
      limiter(async () => {
        const result = await this.lookupWithDeadline(
          provider,
          ip,
          controller.signal,
          globalTimeoutMs
        );
        if (onProgress) {
          completedIndex++;
          onProgress({
            provider: provider.config.name,
            success: result.success,
            index: completedIndex,
            total,
            result,
          });
        }
        return result;
      })
    );
```

(Only the `provider.lookup(...)` call changed; the `onProgress` block and `return result` are unchanged.)

- [ ] **Step 4: Run the timedOut test (GREEN)**

Run: `npm --workspace=backend run test -- src/providers/provider-manager.test.ts`
Expected: PASS — both the concurrency test and the new timedOut test.

- [ ] **Step 5: Full suite + type-check**

Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/src/providers/provider-manager.ts backend/src/providers/provider-manager.test.ts
git commit -m "fix: per-provider deadline race marks straggler providers timedOut"
```

---

### Final P1 verification

- [ ] **Full suite + type-check + lint**

Run: `npm --workspace=backend run test && npm --workspace=backend run type-check && npm --workspace=backend run lint`
Expected: all green.

- [ ] **Sanity check the budget interaction**

Confirm: with `PROVIDER_CONCURRENCY=16` and the deadline race at `globalTimeoutMs`, a single hung provider no longer blocks the response and is reported `timedOut`; a 401/429 provider is hit once (not retried into a ban). These are asserted by the Task 3/4 and Task 2 tests respectively.

---

## Self-Review

**Spec coverage (P1):** #1 → Task 2; #11 → Task 4; #3 → Task 4 (deadline race caps the `+2000ms` providers, so explicit budget re-sizing is unnecessary; default concurrency raised in Task 3); #12 → Task 3; #13 → Task 3; contract C3 (`timedOut`) → Task 1. The remaining-provider `ProviderHttpError` conversion is explicitly scoped as a tracked follow-up.

**Placeholder scan:** Every code step shows real code; commands have expected output. No TBD/TODO. The follow-up note in Task 2 is intentional scoping, not a gap.

**Type consistency:** `ProviderResult.timedOut?: boolean` (Task 1) is the field set in Task 4's deadline result and the test assertions. `ProviderHttpError`/`isRetryableStatus` (Task 2) match their test and the `BaseProvider` predicate. `retry()`'s new `isRetryable?` option matches its call site in `base-provider.ts` and the helpers tests. `queryAll`'s signature is unchanged; `lookupWithDeadline(provider, ip, signal, deadlineMs)` is consumed only inside `queryAll`.
