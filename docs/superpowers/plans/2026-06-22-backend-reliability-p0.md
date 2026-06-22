# Backend Reliability — Phase P0 (Security & Quick Wins) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the `?api_key=` credential leak and land the five highest-leverage low-risk reliability fixes, with no change to existing behavior beyond what each task specifies.

**Architecture:** Six independent tasks, each its own TDD cycle and commit, touching mostly separate files. Two tiny pure helpers are extracted (`stripSensitiveQuery`, rate-limit options, LLM model resolver) so otherwise-untestable config/wiring changes get a real unit test, and so later phases (P1 abort budget, P2 LLM, P5 rate limiting) build on them.

**Tech Stack:** Fastify, pino, `@fastify/rate-limit`, vitest, TypeScript ESM.

**Spec:** `docs/superpowers/specs/2026-06-22-backend-reliability-design.md` (§5 P0). Issue numbers `#n` reference the spec appendix.

## Global Constraints

- Backend is ESM (`"type": "module"`) — every relative import MUST use a `.js` extension (e.g. `import { x } from './scrub.js'`).
- Immutability: never mutate inputs/records in place; return new objects.
- TDD: failing test first; ≥80% coverage maintained. Backend tests are vitest.
- Run a single test file from repo root: `npm --workspace=backend run test -- <path-relative-to-backend> -t "<name>"`.
- Prettier: single quotes, semicolons, trailing commas `es5`, 100-char width.
- Conventional commits (`feat:`/`fix:`/`refactor:`/`test:`). No commit attribution/co-author trailer.
- Do NOT change public API response shapes in P0 (contract changes are P1–P4).

---

### Task 1: Scrub `api_key` from access logs and Sentry (#46) — SECURITY

The credential leak: Fastify is created with `logger: true` (server.ts:40) which uses the **default** pino logger, ignoring the redacting serializers in `config/logger.ts`. The custom `req` serializer logs the full `url` including the `?api_key=` query string, and the Sentry handler logs `request.url` too (server.ts:194,198,207). Fix by wiring the configured logger into Fastify and stripping sensitive query params from any logged URL.

**Files:**
- Create: `backend/src/utils/scrub.ts`
- Create: `backend/src/utils/scrub.test.ts`
- Modify: `backend/src/config/logger.ts:21-30` (req serializer)
- Modify: `backend/src/server.ts:40` (use configured logger) and `:194,198,207` (scrub Sentry URLs)

**Interfaces:**
- Produces: `stripSensitiveQuery(url: string): string` — returns the URL with sensitive query params removed; passthrough when no query string.

- [ ] **Step 1: Write the failing test**

Create `backend/src/utils/scrub.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { stripSensitiveQuery } from './scrub.js';

describe('stripSensitiveQuery', () => {
  it('removes api_key while keeping other params', () => {
    expect(stripSensitiveQuery('/api/v1/lookup/8.8.8.8?api_key=supersecret&x=1')).toBe(
      '/api/v1/lookup/8.8.8.8?x=1'
    );
  });

  it('drops the query string entirely when only api_key is present', () => {
    expect(stripSensitiveQuery('/api/v1/lookup/8.8.8.8?api_key=supersecret')).toBe(
      '/api/v1/lookup/8.8.8.8'
    );
  });

  it('returns the url unchanged when there is no query string', () => {
    expect(stripSensitiveQuery('/api/v1/lookup/8.8.8.8')).toBe('/api/v1/lookup/8.8.8.8');
  });

  it('removes common secret param aliases', () => {
    expect(stripSensitiveQuery('/x?token=abc&apikey=def&key=ghi&keep=1')).toBe('/x?keep=1');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=backend run test -- src/utils/scrub.test.ts`
Expected: FAIL — `Failed to resolve import './scrub.js'`.

- [ ] **Step 3: Write minimal implementation**

Create `backend/src/utils/scrub.ts`:

```typescript
/**
 * Query parameter names that must never appear in logs or error reports.
 */
const SENSITIVE_QUERY_PARAMS = ['api_key', 'apikey', 'token', 'key'];

/**
 * Remove sensitive query parameters from a URL string so it is safe to log.
 * Passthrough when there is no query string.
 */
export function stripSensitiveQuery(url: string): string {
  const qIndex = url.indexOf('?');
  if (qIndex === -1) {
    return url;
  }

  const path = url.slice(0, qIndex);
  const params = new URLSearchParams(url.slice(qIndex + 1));
  for (const name of SENSITIVE_QUERY_PARAMS) {
    params.delete(name);
  }

  const rest = params.toString();
  return rest ? `${path}?${rest}` : path;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=backend run test -- src/utils/scrub.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Wire into the logger serializer**

In `backend/src/config/logger.ts`, add the import at the top and use it in the `req` serializer's `url`:

```typescript
import pino from 'pino';
import { config } from './env.js';
import { stripSensitiveQuery } from '../utils/scrub.js';
```

Change the `req` serializer (lines 22-30) so the URL is scrubbed:

```typescript
    req: (req) => ({
      method: req.method,
      url: stripSensitiveQuery(req.url),
      headers: {
        host: req.headers.host,
        'user-agent': req.headers['user-agent'],
      },
      remoteAddress: req.ip,
    }),
```

- [ ] **Step 6: Wire the configured logger into Fastify and scrub Sentry URLs**

In `backend/src/server.ts`, the configured `logger` is already imported (line 21). Change the Fastify construction (lines 39-44):

```typescript
  const fastify = Fastify({
    logger,
    requestIdLogLabel: 'reqId',
    disableRequestLogging: false,
    trustProxy: true,
  });
```

Add the scrub import near the other imports (after line 21):

```typescript
import { stripSensitiveQuery } from './utils/scrub.js';
```

In the Sentry error handler, scrub every logged URL. Change the breadcrumb (line 194) and the data/capture URLs (lines 198, 207) to use `stripSensitiveQuery(request.url)`:

```typescript
    addBreadcrumb({
      category: 'http',
      message: `${request.method} ${stripSensitiveQuery(request.url)}`,
      level: 'error',
      data: {
        method: request.method,
        url: stripSensitiveQuery(request.url),
        ip: request.ip,
        statusCode: error.statusCode ?? 500,
      },
    });

    // Send the error to Sentry
    captureException(error, {
      method: request.method,
      url: stripSensitiveQuery(request.url),
      ip: request.ip,
    });
```

- [ ] **Step 7: Verify type-check and the scrub suite**

Run: `npm --workspace=backend run type-check`
Expected: no errors.
Run: `npm --workspace=backend run test -- src/utils/scrub.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add backend/src/utils/scrub.ts backend/src/utils/scrub.test.ts backend/src/config/logger.ts backend/src/server.ts
git commit -m "fix(security): scrub api_key from access logs and Sentry reports"
```

---

### Task 2: Abort-aware `sleep()` so the global timeout interrupts retry backoff (#2)

`sleep()` is a bare `setTimeout` (helpers.ts:28-30). `retry()` only checks `signal?.aborted` at the top of each loop iteration (helpers.ts:48), so an abort during the backoff `await sleep(delay)` is not noticed until the full delay elapses (up to `maxDelayMs` = 10s). Make `sleep()` resolve early on abort and have `retry()` pass its signal into it; the existing top-of-loop check then throws `'Aborted'` immediately.

**Files:**
- Modify: `backend/src/utils/helpers.ts:28-30` (sleep) and `:63` (retry passes signal)
- Test: `backend/src/utils/helpers.test.ts` (extend `sleep` and `retry` describes)

**Interfaces:**
- Produces: `sleep(ms: number, signal?: AbortSignal): Promise<void>` — resolves after `ms`, or immediately when `signal` aborts. Backward compatible (signal optional).

- [ ] **Step 1: Write the failing tests**

In `backend/src/utils/helpers.test.ts`, add to the `describe('sleep', ...)` block (after the existing test, before its closing `});`):

```typescript
    it('resolves early when the signal aborts mid-sleep', async () => {
      const controller = new AbortController();
      const start = Date.now();
      const promise = sleep(10000, controller.signal);
      setTimeout(() => controller.abort(), 20);
      await promise;
      expect(Date.now() - start).toBeLessThan(500);
    });

    it('resolves immediately if the signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      const start = Date.now();
      await sleep(10000, controller.signal);
      expect(Date.now() - start).toBeLessThan(100);
    });
```

In the `describe('retry', ...)` block, add:

```typescript
    it('stops quickly when aborted during backoff instead of waiting the full delay', async () => {
      const controller = new AbortController();
      const fn = vi.fn().mockRejectedValue(new Error('boom'));
      const start = Date.now();
      const promise = retry(fn, { retries: 5, delayMs: 5000, signal: controller.signal });
      setTimeout(() => controller.abort(), 20);
      await expect(promise).rejects.toThrow('Aborted');
      expect(Date.now() - start).toBeLessThan(1000);
    });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --workspace=backend run test -- src/utils/helpers.test.ts -t "aborts mid-sleep"`
Expected: FAIL — the sleep waits the full 10s (test times out or exceeds 500ms).

- [ ] **Step 3: Make `sleep()` abort-aware**

Replace `backend/src/utils/helpers.ts` lines 25-30:

```typescript
/**
 * Sleep for specified milliseconds. Resolves early if the optional signal aborts.
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
```

- [ ] **Step 4: Pass the signal into the backoff sleep**

In `retry()`, change line 63 (`await sleep(delay);`) to:

```typescript
        await sleep(delay, signal);
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm --workspace=backend run test -- src/utils/helpers.test.ts`
Expected: PASS (all helpers tests, including the 3 new ones).

- [ ] **Step 6: Commit**

```bash
git add backend/src/utils/helpers.ts backend/src/utils/helpers.test.ts
git commit -m "fix: make sleep abort-aware so global timeout interrupts retry backoff"
```

---

### Task 3: Detach `trackProviderStats` from the hot path (#16)

`executeProviderLookup` awaits `trackProviderStats` (ip-lookup.ts:146) before correlating and responding — ~26 provider-stat DB writes sit on the response path. `trackProviderStats` already swallows its own errors (ip-lookup.ts:440-442), so it is safe to fire-and-forget.

**Files:**
- Modify: `backend/src/services/ip-lookup.ts:145-146`
- Test: `backend/src/services/__tests__/ip-lookup.test.ts`

- [ ] **Step 1: Write the failing test**

In `backend/src/services/__tests__/ip-lookup.test.ts`, inside the live-lookup `describe` block (near the existing "should track provider stats after querying" test at line 344), add:

```typescript
    it('does not block the response on provider-stats writes', async () => {
      mockCacheGet.mockResolvedValue(null);
      mockDbGetIpRecord.mockResolvedValue(null);
      mockQueryAll.mockResolvedValue([createProviderResult({ provider: 'ip-api.com' })]);
      mockCorrelate.mockReturnValue(createMockRecord('8.8.8.8'));

      let statsResolved = false;
      mockDbUpdateProviderStats.mockImplementation(
        () =>
          new Promise<void>((resolve) =>
            setTimeout(() => {
              statsResolved = true;
              resolve();
            }, 200)
          )
      );

      await service.lookup('8.8.8.8', false, false);

      // The response returned before the (slow) stats writes completed.
      expect(statsResolved).toBe(false);
    });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=backend run test -- src/services/__tests__/ip-lookup.test.ts -t "does not block the response"`
Expected: FAIL — `expected true to be false` (the lookup awaited the 200ms stats writes).

- [ ] **Step 3: Detach the stats call**

In `backend/src/services/ip-lookup.ts`, replace lines 145-146:

```typescript
    // Track provider stats off the hot path (it swallows its own errors)
    void this.trackProviderStats(providerResults).catch((error) => {
      logger.warn({ error }, 'Provider stats tracking failed (detached)');
    });
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm --workspace=backend run test -- src/services/__tests__/ip-lookup.test.ts`
Expected: PASS — the new test and all existing ip-lookup tests (the pre-existing "should track provider stats" test still passes because `updateProviderStats` is still invoked synchronously within `executeProviderLookup`).

- [ ] **Step 5: Commit**

```bash
git add backend/src/services/ip-lookup.ts backend/src/services/__tests__/ip-lookup.test.ts
git commit -m "perf: detach provider-stats tracking from the lookup response path"
```

---

### Task 4: Fix request-coalescing key so concurrent same-IP lookups dedupe (#15)

The coalescing key is `${ip}:${forceRefresh}:${includeLLMAnalysis}` (ip-lookup.ts:114). Two concurrent lookups of the same IP with different `includeLLMAnalysis` get different keys and trigger two full provider fan-outs. Coalesce on `ip` + `forceRefresh` only; the first in-flight caller's `includeLLMAnalysis` is shared (LLM enrichment is reworked out-of-band in P2).

**Files:**
- Modify: `backend/src/services/ip-lookup.ts:112-114`
- Test: `backend/src/services/__tests__/ip-lookup.test.ts`

- [ ] **Step 1: Write the failing test**

In the `describe('request coalescing', ...)` block (line 412) of `ip-lookup.test.ts`, add:

```typescript
    it('coalesces concurrent same-IP lookups even with different includeLLMAnalysis', async () => {
      mockCacheGet.mockResolvedValue(null);
      mockDbGetIpRecord.mockResolvedValue(null);

      let resolveQuery!: (value: ProviderResult[]) => void;
      mockQueryAll.mockReturnValue(
        new Promise<ProviderResult[]>((resolve) => {
          resolveQuery = resolve;
        })
      );
      mockCorrelate.mockReturnValue(createMockRecord('8.8.8.8'));

      const lookup1 = service.lookup('8.8.8.8', false, false); // no LLM
      const lookup2 = service.lookup('8.8.8.8', false, true); // wants LLM

      resolveQuery([createProviderResult({ provider: 'ip-api.com' })]);
      await Promise.all([lookup1, lookup2]);

      expect(mockQueryAll).toHaveBeenCalledTimes(1);
    });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=backend run test -- src/services/__tests__/ip-lookup.test.ts -t "different includeLLMAnalysis"`
Expected: FAIL — `expected "queryAll" to be called 1 times, but got 2`.

- [ ] **Step 3: Narrow the coalescing key**

In `backend/src/services/ip-lookup.ts`, replace lines 112-114:

```typescript
    // Step 4: Request coalescing — concurrent lookups for the same IP share a
    // single in-flight provider query. Keyed on IP + forceRefresh only; the
    // first caller's includeLLMAnalysis is shared (LLM is enriched out-of-band).
    const coalescingKey = `${ip}:${forceRefresh}`;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm --workspace=backend run test -- src/services/__tests__/ip-lookup.test.ts`
Expected: PASS — the new test plus the existing coalescing tests.

- [ ] **Step 5: Commit**

```bash
git add backend/src/services/ip-lookup.ts backend/src/services/__tests__/ip-lookup.test.ts
git commit -m "fix: coalesce concurrent same-IP lookups regardless of LLM flag"
```

---

### Task 5: Remove rate-limit hard-ban so bursts get a recoverable 429 (#44)

`ban: config.rateLimitBurst` (server.ts:74) turns a client into a hard 403 ban after exceeding the window `rateLimitBurst` times, instead of a recoverable 429. Extract the rate-limit options into a tested helper (P5 extends it with a Redis store) and drop `ban`.

**Files:**
- Create: `backend/src/config/rate-limit.ts`
- Create: `backend/src/config/rate-limit.test.ts`
- Modify: `backend/src/server.ts:69-85`

**Interfaces:**
- Produces: `buildGlobalRateLimitOptions(config: AppConfig): RateLimitOptions` — global rate-limit plugin options with no `ban`.

- [ ] **Step 1: Write the failing test**

Create `backend/src/config/rate-limit.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { buildGlobalRateLimitOptions } from './rate-limit.js';

const baseConfig = { rateLimitPerMinute: 60, rateLimitBurst: 600 } as any;

describe('buildGlobalRateLimitOptions', () => {
  it('does not configure a hard ban', () => {
    const opts = buildGlobalRateLimitOptions(baseConfig);
    expect('ban' in opts).toBe(false);
  });

  it('sets max from rateLimitPerMinute and a one-minute window', () => {
    const opts = buildGlobalRateLimitOptions(baseConfig);
    expect(opts.max).toBe(60);
    expect(opts.timeWindow).toBe('1 minute');
  });

  it('builds a 429-shaped error response (not a 403)', () => {
    const opts = buildGlobalRateLimitOptions(baseConfig);
    const body = opts.errorResponseBuilder!({} as any, { after: '30s' } as any);
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=backend run test -- src/config/rate-limit.test.ts`
Expected: FAIL — `Failed to resolve import './rate-limit.js'`.

- [ ] **Step 3: Write the helper**

Create `backend/src/config/rate-limit.ts`:

```typescript
import type { AppConfig } from './env.js';

/**
 * Global rate-limit plugin options.
 * No `ban`: exceeding the window returns a recoverable 429, never a hard 403.
 * (P5 will add a shared Redis store for cluster-wide consistency.)
 */
export function buildGlobalRateLimitOptions(config: AppConfig) {
  return {
    global: true,
    max: config.rateLimitPerMinute,
    timeWindow: '1 minute',
    cache: 10000,
    allowList: ['127.0.0.1'],
    errorResponseBuilder: (_request: unknown, context: { after: string }) => ({
      error: 'Rate limit exceeded',
      code: 'RATE_LIMIT_EXCEEDED',
      message: `Too many requests. Try again in ${context.after}`,
      retryAfter: context.after,
    }),
  };
}
```

> Note: if `AppConfig` is not an exported type name in `config/env.ts`, import the actual exported config type (check `export type` / `export interface` in `env.ts`) or type the parameter as `typeof config`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=backend run test -- src/config/rate-limit.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Use the helper in server.ts**

In `backend/src/server.ts`, add the import (after line 6):

```typescript
import { buildGlobalRateLimitOptions } from './config/rate-limit.js';
```

Replace the rate-limit registration (lines 69-85) with:

```typescript
  // Rate Limiting (no hard ban; see config/rate-limit.ts)
  await fastify.register(rateLimit, buildGlobalRateLimitOptions(config));
```

- [ ] **Step 6: Verify type-check and tests**

Run: `npm --workspace=backend run type-check`
Expected: no errors.
Run: `npm --workspace=backend run test -- src/config/rate-limit.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/src/config/rate-limit.ts backend/src/config/rate-limit.test.ts backend/src/server.ts
git commit -m "fix: drop rate-limit hard ban so bursts return a recoverable 429"
```

---

### Task 6: Fix the invalid OpenAI default model (#28)

For the `openai` provider the default model chains `LLM_MODEL → OLLAMA_MODEL → 'minimax-m2.5'` (llm-analysis.ts:135-137) — an invalid model for the default Groq endpoint, discovered only as a per-request API error. Resolve the default to a valid Groq model and stop chaining into the Ollama model. Extract a tested resolver.

**Files:**
- Create: `backend/src/services/llm-model.ts`
- Create: `backend/src/services/llm-model.test.ts`
- Modify: `backend/src/services/llm-analysis.ts:135-137`

**Interfaces:**
- Produces: `resolveModel(provider: 'openai' | 'ollama'): string` — reads `LLM_MODEL`/`OLLAMA_MODEL` env, returns a provider-appropriate default.

- [ ] **Step 1: Write the failing test**

Create `backend/src/services/llm-model.test.ts`:

```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveModel } from './llm-model.js';

describe('resolveModel', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = { ...original };
    delete process.env.LLM_MODEL;
    delete process.env.OLLAMA_MODEL;
  });
  afterEach(() => {
    process.env = original;
  });

  it('defaults openai to a valid Groq model, not minimax-m2.5', () => {
    expect(resolveModel('openai')).toBe('llama-3.3-70b-versatile');
  });

  it('does not fall back to OLLAMA_MODEL for the openai provider', () => {
    process.env.OLLAMA_MODEL = 'mistral:latest';
    expect(resolveModel('openai')).toBe('llama-3.3-70b-versatile');
  });

  it('honors an explicit LLM_MODEL for openai', () => {
    process.env.LLM_MODEL = 'llama-3.1-8b-instant';
    expect(resolveModel('openai')).toBe('llama-3.1-8b-instant');
  });

  it('defaults ollama to mistral:latest', () => {
    expect(resolveModel('ollama')).toBe('mistral:latest');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=backend run test -- src/services/llm-model.test.ts`
Expected: FAIL — `Failed to resolve import './llm-model.js'`.

- [ ] **Step 3: Write the resolver**

Create `backend/src/services/llm-model.ts`:

```typescript
import { getEnvString } from '../utils/helpers.js';

/**
 * Resolve the LLM model for a provider.
 * openai: a valid Groq model by default (NOT chained to OLLAMA_MODEL).
 * ollama: the local Ollama model.
 */
export function resolveModel(provider: 'openai' | 'ollama'): string {
  if (provider === 'openai') {
    return getEnvString('LLM_MODEL', 'llama-3.3-70b-versatile');
  }
  return getEnvString('OLLAMA_MODEL', 'mistral:latest');
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=backend run test -- src/services/llm-model.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Use the resolver in the service**

In `backend/src/services/llm-analysis.ts`, add the import near the top with the other local imports:

```typescript
import { resolveModel } from './llm-model.js';
```

Replace lines 135-137:

```typescript
    this.model = resolveModel(this.provider);
```

- [ ] **Step 6: Verify type-check and tests**

Run: `npm --workspace=backend run type-check`
Expected: no errors.
Run: `npm --workspace=backend run test -- src/services/llm-model.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/src/services/llm-model.ts backend/src/services/llm-model.test.ts backend/src/services/llm-analysis.ts
git commit -m "fix: default openai LLM provider to a valid Groq model"
```

---

### Final P0 verification

- [ ] **Run the full backend test suite**

Run: `npm --workspace=backend run test`
Expected: all tests PASS (existing + the new scrub, helpers, rate-limit, llm-model, and ip-lookup tests).

- [ ] **Type-check and lint**

Run: `npm --workspace=backend run type-check && npm --workspace=backend run lint`
Expected: no errors.

- [ ] **Manual security check (the leak this phase closes)**

Start the server (`npm run dev`), issue `curl 'http://localhost:3000/api/v1/lookup/8.8.8.8?api_key=LEAKTEST'`, and confirm `LEAKTEST` does **not** appear in the server stdout logs.

---

## Self-Review

**Spec coverage (P0):** #46 → Task 1; #2 → Task 2; #16 → Task 3; #15 → Task 4; #44 → Task 5; #28 → Task 6. All six P0 issues covered.

**Placeholder scan:** No TBD/TODO; every code step shows real code; every test step shows a runnable command with expected output. One conditional note (Task 5 Step 3) about the `AppConfig` type name is an explicit instruction, not a gap.

**Type consistency:** `stripSensitiveQuery(url: string): string` used identically in logger.ts and server.ts. `sleep(ms, signal?)` signature matches its call site in `retry`. `resolveModel('openai'|'ollama')` matches `this.provider`'s type. `buildGlobalRateLimitOptions(config)` returns the options object consumed by `fastify.register(rateLimit, ...)`. Test fixtures (`createProviderResult`, `createMockRecord`, mock fns) match the existing `ip-lookup.test.ts` harness.
