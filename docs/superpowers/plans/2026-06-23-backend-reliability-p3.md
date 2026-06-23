# Backend Reliability — Phase P3 (Streaming / SSE Hardening) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SSE streams never die silently and disconnects cancel in-flight work. The lookup stream gets a heartbeat + disconnect-abort; reverse-dns/geofence stop double-ending and always finish cleanly; the frontend hooks gain a watchdog, a request-id guard, and stop clobbering partial results.

**Architecture:** Five tasks. Backend: (1) streaming-lookup heartbeat + disconnect-abort threaded into `queryAll`; (2) reverse-dns `raw.end()` guard + abort `resolveStream`; (3) geofence `allSettled` + `done`-in-finally + disconnect-abort + body-read timeout. Frontend: (4) `useStreamingLookup` watchdog + request-id guard + parse-error logging; (5) `useReverseDnsLookup` abortable standard path + `useGeofenceStream` preserve partials.

**Tech Stack:** Fastify SSE (`reply.raw`), `p-limit`, React hooks, vitest (backend Node, frontend jsdom + React Testing Library).

**Spec:** `docs/superpowers/specs/2026-06-22-backend-reliability-design.md` (§5 P3). Issue numbers `#n` reference the spec appendix.

## Global Constraints

- Backend is ESM — relative imports use `.js` extensions. Frontend is TS/TSX (Vite).
- Immutability: build new state objects; functional `setState` updaters in hooks.
- TDD: failing test first; ≥80% coverage. Backend tests: `npm --workspace=backend run test -- <path>`. Frontend tests: `npm --workspace=frontend run test -- <path>` (vitest + jsdom).
- Prettier: single quotes, semicolons, trailing commas `es5`, 100-char width. Conventional commits; NO co-author/attribution trailer.
- The heartbeat pattern (mirror verbatim): `const heartbeat = setInterval(() => { if (clientDisconnected) return; try { raw.write(':heartbeat\n\n'); } catch { clientDisconnected = true; } }, 15_000);` cleared with `clearInterval(heartbeat)` in a `finally`.
- Current facts (P3 code digest): `streaming-lookup.ts` has `clientDisconnected` + `request.raw.on('close')` but NO heartbeat; `queryAll(ip, globalTimeoutMs?, onProgress?)` has NO external-signal param (creates its own `AbortController`); `reverse-dns.ts` `raw.end()` is unguarded (double-call possible when stream timeout fires mid-resolve); `geofence-service.run()` uses `Promise.all` and emits `done` inside `try` (not `finally`); `http-fetcher` honors the abort signal but the per-hop timeout is cleared before the body read; frontend `useStreamingLookup` has no watchdog/requestId guard and silently swallows `JSON.parse` errors; `useReverseDnsLookup.cancel()` does not abort the standard path (`resolveStandard` never sets `abortControllerRef`, and `apiClient.reverseDnsBatch` takes no signal); `useGeofenceStream`'s catch block clobbers partials with `{ ...initialState, error }`.

---

### Task 1: Streaming-lookup heartbeat + disconnect-abort (#30, #31)

`backend/src/routes/streaming-lookup.ts` has no heartbeat, so a slow provider phase (up to 5s) sends zero bytes and idle proxies kill the stream; and a client disconnect doesn't cancel the provider fan-out. Add the heartbeat, thread an `AbortController` (aborted on `close`) into `queryAll`, and guard `raw.end()`.

**Files:**
- Modify: `backend/src/providers/provider-manager.ts` (`queryAll` accepts an optional external signal)
- Modify: `backend/src/routes/streaming-lookup.ts` (heartbeat, abort-on-close, pass signal, guard `raw.end`)
- Modify: `backend/src/providers/provider-manager.test.ts` (external-signal test)
- Modify: `backend/src/routes/__tests__/streaming-lookup.test.ts` (heartbeat present + abort on disconnect)

**Interfaces:**
- Changed: `queryAll(ip, globalTimeoutMs?, onProgress?, externalSignal?: AbortSignal)` — when `externalSignal` aborts, the internal controller aborts (composes with the global timeout).

- [ ] **Step 1: Write the failing test for `queryAll` external signal**

In `backend/src/providers/provider-manager.test.ts`, add:

```typescript
  it('aborts in-flight provider work when an external signal fires', async () => {
    const aborted: boolean[] = [];
    const hang = {
      config: { name: 'hang' },
      isEnabled: () => true,
      lookup: (_ip: string, signal: AbortSignal) =>
        new Promise<ProviderResult>((resolve) => {
          signal.addEventListener('abort', () => {
            aborted.push(true);
            resolve({ provider: 'hang', success: false, latencyMs: 0, error: 'aborted' });
          });
        }),
    };
    (pm as unknown as { providers: unknown[] }).providers = [hang];

    const external = new AbortController();
    const promise = pm.queryAll('8.8.8.8', 10000, undefined, external.signal);
    external.abort();
    await promise;
    expect(aborted).toContain(true);
  });
```

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/providers/provider-manager.test.ts -t "external signal"`
Expected: FAIL — `queryAll` ignores the 4th arg; the external abort never reaches the provider.

- [ ] **Step 3: Thread the external signal into `queryAll`**

In `backend/src/providers/provider-manager.ts`, change the `queryAll` signature to add the optional param and compose it with the internal controller (right after the `const timeout = setTimeout(...)` line):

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
    }) => void,
    externalSignal?: AbortSignal
  ): Promise<ProviderResult[]> {
    const limiter = pLimit(getEnvNumber('PROVIDER_CONCURRENCY', 16));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), globalTimeoutMs);

    // Compose an external signal (e.g. SSE client disconnect) with the global timeout.
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
```

In the existing `finally { clearTimeout(timeout); }`, also remove the listener:

```typescript
    } finally {
      clearTimeout(timeout);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
```

- [ ] **Step 4: Run it (GREEN)**

Run: `npm --workspace=backend run test -- src/providers/provider-manager.test.ts`
Expected: PASS — all provider-manager tests including the new one.

- [ ] **Step 5: Write the failing streaming test (heartbeat)**

In `backend/src/routes/__tests__/streaming-lookup.test.ts`, add a test using the existing `collectSseEvents` harness that asserts a `:heartbeat` line is written when the provider phase is slow. Because 15s real time is impractical, make the heartbeat interval configurable via env (see Step 7) and set it tiny in the test:

```typescript
  it('writes SSE heartbeats during a slow provider phase', async () => {
    process.env.SSE_HEARTBEAT_MS = '10';
    // mock ipLookupService so getCached → null and queryAll resolves after ~50ms
    // (slow enough for a couple of 10ms heartbeats). Capture raw writes via collectSseEvents,
    // and assert at least one raw chunk includes ':heartbeat'.
    delete process.env.SSE_HEARTBEAT_MS;
  });
```

> Adapt `collectSseEvents` if needed so it also retains the raw `:heartbeat` comment lines (they are not `data:` events). If the harness only parses `data:` events, capture the raw chunk strings too and assert on them.

- [ ] **Step 6: Run it (RED)**

Run: `npm --workspace=backend run test -- src/routes/__tests__/streaming-lookup.test.ts -t "heartbeat"`
Expected: FAIL — no `:heartbeat` is ever written.

- [ ] **Step 7: Add the heartbeat + abort-on-close + guarded end**

In `backend/src/routes/streaming-lookup.ts`, after the `clientDisconnected`/`close` setup (digest lines 80-84), add the abort controller and heartbeat:

```typescript
      let clientDisconnected = false;
      const abortController = new AbortController();
      request.raw.on('close', () => {
        clientDisconnected = true;
        abortController.abort();
      });

      const heartbeatMs = getEnvNumber('SSE_HEARTBEAT_MS', 15000);
      const heartbeat = setInterval(() => {
        if (clientDisconnected) return;
        try {
          raw.write(':heartbeat\n\n');
        } catch {
          clientDisconnected = true;
        }
      }, heartbeatMs);
```

Ensure `getEnvNumber` is imported from `../utils/helpers.js`. Pass `abortController.signal` as the 4th arg to the `queryAll(...)` call (digest line 148):

```typescript
        const providerResults = await providerManager.queryAll(
          ip,
          globalTimeoutMs,
          (progressEvent) => { /* unchanged sendEvent('provider_complete', ...) */ },
          abortController.signal
        );
```

Introduce a single guarded `endStream()` that clears the heartbeat and ends once:

```typescript
      let streamEnded = false;
      const endStream = () => {
        if (streamEnded) return;
        streamEnded = true;
        clearInterval(heartbeat);
        if (!raw.writableEnded) {
          try { raw.end(); } catch { /* ignore */ }
        }
      };
```

Replace every `raw.end(); return reply.hijack();` exit (digest lines 127-128, 172-173, 212-213, 219-221) with `endStream(); return reply.hijack();`. This removes the unguarded double-`raw.end()` and guarantees the heartbeat is cleared on every path.

- [ ] **Step 8: Run it (GREEN) + full suite**

Run: `npm --workspace=backend run test -- src/routes/__tests__/streaming-lookup.test.ts`
Expected: PASS (heartbeat test + the P2 tests).
Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

- [ ] **Step 9: Commit**

```bash
git add backend/src/providers/provider-manager.ts backend/src/providers/provider-manager.test.ts backend/src/routes/streaming-lookup.ts backend/src/routes/__tests__/streaming-lookup.test.ts
git commit -m "fix(sse): heartbeat + disconnect-abort for the lookup stream"
```

> **Follow-up (tracked):** threading the disconnect signal into the LLM enrichment call (the SSE path awaits `enrichWithLLM`). The LLM is already breaker-protected + 8s-bounded (P2), so a disconnect wastes at most one bounded call. Record in the ledger.

---

### Task 2: Reverse-DNS `raw.end()` guard + abortable `resolveStream` (#32)

In `backend/src/routes/reverse-dns.ts`, `raw.end()` can fire twice (the stream-timeout callback at digest line 265 and the happy path at line 305) and `resolveStream` is not cancelled on timeout/disconnect. Add a single guarded end and thread an `AbortSignal` into `resolveStream`.

**Files:**
- Modify: `backend/src/routes/reverse-dns.ts`
- Modify: `backend/src/services/reverse-dns-service.ts` (`resolveStream` accepts an `AbortSignal`)
- Modify: `backend/src/routes/__tests__/reverse-dns.test.ts`

**Interfaces:**
- Changed: `resolveStream(ips, onResult, signal?: AbortSignal)` — stops issuing further DNS lookups once `signal` aborts.

- [ ] **Step 1: Write the failing test**

In `backend/src/routes/__tests__/reverse-dns.test.ts`, add a test that drives the streaming endpoint with a stream timeout that fires while `resolveStream` is mid-flight, and asserts the response stream ends exactly once (no double-`end` / no duplicate terminal event). Read the existing reverse-dns test harness and mirror its app+inject pattern; assert the captured terminal events contain at most one end. If observing the double-end directly is impractical, assert behaviorally that `service.resolveStream` is invoked with a signal and that aborting it stops further `onResult` callbacks.

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/routes/__tests__/reverse-dns.test.ts -t "end"`
Expected: FAIL — `resolveStream` takes no signal / `raw.end` is unguarded.

- [ ] **Step 3: Guard `raw.end()` and thread the signal**

In `backend/src/routes/reverse-dns.ts`, introduce a single guarded end and an `AbortController` aborted by both the timeout and the client `close`:

```typescript
      const abortController = new AbortController();
      request.raw.on('close', () => {
        clientDisconnected = true;
        abortController.abort();
      });

      let streamEnded = false;
      const endStream = () => {
        if (streamEnded || raw.writableEnded) return;
        streamEnded = true;
        try { raw.end(); } catch { /* ignore */ }
      };
```

In the stream-timeout callback (digest lines 258-269) abort the controller and call `endStream()` instead of `raw.end()`:

```typescript
      const streamTimeout = setTimeout(() => {
        streamTimedOut = true;
        clientDisconnected = true;
        abortController.abort();
        try {
          raw.write(`data: ${JSON.stringify({ event: 'dns_error', error: 'Stream timeout exceeded' })}\n\n`);
        } catch { /* ignore */ }
        endStream();
      }, config.reverseDnsStreamTimeoutMs);
```

Pass `abortController.signal` into `resolveStream` (digest line 285) and replace the happy-path `raw.end()` (line 305) and the catch-block `raw.end()` (line 312) with `endStream()`:

```typescript
        const summary = await service.resolveStream(
          uniqueIps,
          (result) => { if (!streamTimedOut) sendEvent('dns_result', result); },
          abortController.signal
        );
        // ... augment + sendEvent('dns_complete', augmented) ...
        endStream();
```

In `backend/src/services/reverse-dns-service.ts`, add an optional `signal?: AbortSignal` parameter to `resolveStream` and stop scheduling further lookups once it aborts (check `signal?.aborted` at the top of the per-IP loop / batch, and pass it into the underlying DNS resolution where applicable). Read the real method to place the check minimally.

- [ ] **Step 4: Run it (GREEN) + full suite**

Run: `npm --workspace=backend run test -- src/routes/__tests__/reverse-dns.test.ts`
Expected: PASS.
Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/routes/reverse-dns.ts backend/src/services/reverse-dns-service.ts backend/src/routes/__tests__/reverse-dns.test.ts
git commit -m "fix(sse): guard reverse-dns stream end and abort resolveStream on timeout/disconnect"
```

---

### Task 3: Geofence `allSettled` + `done`-in-finally + disconnect-abort + body-read timeout (#33, #34, #35)

`GeofenceService.run()` uses `Promise.all` (one region throwing skips the verdict and `done`), the route never aborts `run()` on disconnect, and the http-fetcher's timeout is cleared before the body read.

**Files:**
- Modify: `backend/src/services/geofence/geofence-service.ts` (`allSettled`, `done` in `finally`, accept external signal)
- Modify: `backend/src/routes/geofence.ts` (abort `run()` on disconnect)
- Modify: `backend/src/services/geofence/http-fetcher.ts` (keep the timeout/abort active across the body read)
- Modify: `backend/src/services/geofence/__tests__/geofence-service.test.ts`
- Modify: `backend/src/services/geofence/__tests__/http-fetcher.test.ts`

**Interfaces:**
- Changed: `GeofenceService.run(url, onEvent, externalSignal?: AbortSignal)` — composes the external signal with its internal timeout; always emits `done` in a `finally`; one failing region no longer wipes the verdict.

- [ ] **Step 1: Write the failing test (one region fails → verdict + done still emitted)**

In `backend/src/services/geofence/__tests__/geofence-service.test.ts`, add:

```typescript
  it('emits verdict and done even when one region fetch throws', async () => {
    const events: Array<[string, unknown]> = [];
    const good = { region: 'us', fetch: async () => ({ region: 'us', ok: true } as never) };
    const bad = { region: 'eu', fetch: async () => { throw new Error('region down'); } };
    const service = new GeofenceService({ regions: [good, bad] as never, overallTimeoutMs: 1000 });
    await service.run('https://example.com', (type, data) => events.push([type, data]));
    const types = events.map((e) => e[0]);
    expect(types).toContain('verdict');
    expect(types).toContain('done');
  });
```

(Match the real `FetchResult`/region-fetcher shape from the existing test file; adjust the fixtures accordingly.)

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=backend run test -- src/services/geofence/__tests__/geofence-service.test.ts -t "one region"`
Expected: FAIL — `Promise.all` rejects on the bad region → only `error` emitted, no `verdict`/`done`.

- [ ] **Step 3: `allSettled` + `done`-in-finally + external signal**

In `backend/src/services/geofence/geofence-service.ts`, rewrite `run()` (digest lines 29-54):

```typescript
  async run(url: string, onEvent: EventHandler, externalSignal?: AbortSignal): Promise<void> {
    onEvent('started', { url, regions: this.cfg.regions.map((f) => f.region) });

    const controller = new AbortController();
    const overallTimer = setTimeout(() => controller.abort(), this.cfg.overallTimeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const results: FetchResult[] = [];
    let doneSent = false;
    try {
      const settled = await Promise.allSettled(
        this.cfg.regions.map(async (f) => {
          const result = await f.fetch(url, controller.signal);
          results.push(result);
          onEvent('result', result);
        })
      );
      for (const s of settled) {
        if (s.status === 'rejected') {
          onEvent('region_error', {
            error: s.reason instanceof Error ? s.reason.message : 'region failed',
          });
        }
      }
      const verdict = analyzeGeofence(results);
      onEvent('verdict', verdict);
    } catch (err) {
      onEvent('error', { error: err instanceof Error ? err.message : 'unknown error' });
    } finally {
      clearTimeout(overallTimer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
      if (!doneSent) {
        doneSent = true;
        onEvent('done', {});
      }
    }
  }
```

- [ ] **Step 4: Route passes the disconnect signal**

In `backend/src/routes/geofence.ts`, create an `AbortController`, abort on `close`, and pass its signal to `run()` (digest lines 77-99):

```typescript
      let clientDisconnected = false;
      const abortController = new AbortController();
      request.raw.on('close', () => {
        clientDisconnected = true;
        abortController.abort();
      });
      // ... heartbeat unchanged ...
        await service.run(url, (type, data) => sendEvent(type, data), abortController.signal);
```

- [ ] **Step 5: http-fetcher body-read timeout (#35)**

In `backend/src/services/geofence/http-fetcher.ts`, the per-hop timer is cleared at digest line 51 before the body is read, so a slow body hangs uncovered. Keep an abort active across the body read: do NOT `clearTimeout(timer)` / `removeEventListener` until AFTER the body has been consumed (or re-arm a read-phase timer that aborts `controller`). Read the real body-read block (after line 52) and move the cleanup to after the read, or wrap the read in its own timeout. Add a focused test in `http-fetcher.test.ts` that a stalled body read is aborted within the timeout.

- [ ] **Step 6: Run tests (GREEN) + full suite**

Run: `npm --workspace=backend run test -- src/services/geofence/__tests__/geofence-service.test.ts src/services/geofence/__tests__/http-fetcher.test.ts`
Expected: PASS.
Run: `npm --workspace=backend run type-check && npm --workspace=backend run test`
Expected: all PASS (the existing geofence route test must still pass — it may need a `region_error`/`done` ordering tweak; update it if so and note it).

- [ ] **Step 7: Commit**

```bash
git add backend/src/services/geofence/geofence-service.ts backend/src/routes/geofence.ts backend/src/services/geofence/http-fetcher.ts backend/src/services/geofence/__tests__/geofence-service.test.ts backend/src/services/geofence/__tests__/http-fetcher.test.ts
git commit -m "fix(geofence): allSettled + done-in-finally, disconnect-abort, body-read timeout"
```

---

### Task 4: Frontend `useStreamingLookup` watchdog + request-id guard + parse logging (#36, #39, #40)

`frontend/src/hooks/useStreamingLookup.ts` has no watchdog (a stalled stream spins forever), no request-id guard (a stale `onerror` from a previous lookup can fire `fallbackLookup`), and silently swallows per-message `JSON.parse` errors.

**Files:**
- Modify: `frontend/src/hooks/useStreamingLookup.ts`
- Create: `frontend/src/hooks/__tests__/useStreamingLookup.test.ts`

**Interfaces:**
- Internal: a `requestIdRef` incremented per `startLookup`; `onmessage`/`onerror` bail if their captured id is stale. A watchdog `setTimeout` (reset on each message, cleared on terminal events) sets a timeout error.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/hooks/__tests__/useStreamingLookup.test.ts` using `@testing-library/react`'s `renderHook` + `act`, with a mock `EventSource` (jsdom has none):

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useStreamingLookup } from '../useStreamingLookup';

class MockEventSource {
  static instances: MockEventSource[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }
  emit(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

describe('useStreamingLookup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockEventSource.instances = [];
    (globalThis as unknown as { EventSource: unknown }).EventSource = MockEventSource;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('times out via the watchdog when the stream stalls', async () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('8.8.8.8'));
    act(() => vi.advanceTimersByTime(70000));
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.isStreaming).toBe(false);
  });

  it('ignores a stale onerror from a previous lookup', async () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('1.1.1.1'));
    const first = MockEventSource.instances[0];
    act(() => result.current.startLookup('8.8.8.8'));
    act(() => first.onerror?.());
    expect(result.current.error).toBeNull();
  });
});
```

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=frontend run test -- src/hooks/__tests__/useStreamingLookup.test.ts`
Expected: FAIL — no watchdog (spinner never errors); stale `onerror` acts on the new lookup.

- [ ] **Step 3: Add the request-id guard, watchdog, and parse logging**

In `frontend/src/hooks/useStreamingLookup.ts`, add a `requestIdRef` and a `watchdogRef`:

```typescript
  const requestIdRef = useRef(0);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const WATCHDOG_MS = 60000;
```

Inside `startLookup`, after `cancel()`:

```typescript
      const myId = ++requestIdRef.current;
      const armWatchdog = () => {
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        watchdogRef.current = setTimeout(() => {
          if (requestIdRef.current !== myId) return;
          eventSourceRef.current?.close();
          eventSourceRef.current = null;
          setState((prev) => ({ ...prev, isStreaming: false, error: 'Lookup timed out' }));
        }, WATCHDOG_MS);
      };
      armWatchdog();
```

In `onmessage`, first line: `if (requestIdRef.current !== myId) return;` then `armWatchdog();` (reset on activity). On terminal events (`lookup_complete`, `lookup_error`) clear the watchdog: `if (watchdogRef.current) clearTimeout(watchdogRef.current);`. Replace the silent `catch {}` (digest line 165) with `catch (err) { console.warn('SSE parse error', event.data, err); }`. In `onerror`, first line: `if (requestIdRef.current !== myId) return;` and clear the watchdog. Ensure `cancel()` clears the watchdog too.

- [ ] **Step 4: Run it (GREEN) + frontend suite**

Run: `npm --workspace=frontend run test -- src/hooks/__tests__/useStreamingLookup.test.ts`
Expected: PASS.
Run: `npm --workspace=frontend run test && npm --workspace=frontend run type-check`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/hooks/useStreamingLookup.ts frontend/src/hooks/__tests__/useStreamingLookup.test.ts
git commit -m "fix(ui): watchdog timeout + request-id guard + parse logging for the lookup stream"
```

---

### Task 5: Frontend `useReverseDnsLookup` abortable standard path + `useGeofenceStream` preserve partials (#37, #38)

`cancel()` does not abort the reverse-dns standard path, and `useGeofenceStream`'s catch block clobbers partial results with `{ ...initialState, error }`.

**Files:**
- Modify: `frontend/src/lib/api.ts` (`reverseDnsBatch` forwards a signal)
- Modify: `frontend/src/hooks/useReverseDnsLookup.ts` (register an AbortController in `resolveStandard`; request-id guard)
- Modify: `frontend/src/hooks/useGeofenceStream.ts` (preserve partials in the catch block)
- Create: `frontend/src/hooks/__tests__/useReverseDnsLookup.test.ts`

**Interfaces:**
- Changed: `apiClient.reverseDnsBatch(ips, signal?: AbortSignal)` — forwards the signal to `fetchWithTimeout`.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/hooks/__tests__/useReverseDnsLookup.test.ts`: mock `apiClient.reverseDnsBatch` to capture the `signal` arg and return a promise that rejects with an `AbortError` when the signal aborts; start the standard path, call `cancel()`, and assert the captured signal is aborted and no error state is set (aborted request must not surface as an error). Mirror the renderHook+act pattern from Task 4.

- [ ] **Step 2: Run it (RED)**

Run: `npm --workspace=frontend run test -- src/hooks/__tests__/useReverseDnsLookup.test.ts`
Expected: FAIL — `resolveStandard` never wires an AbortController; `cancel()` cannot abort it.

- [ ] **Step 3: Forward a signal through `reverseDnsBatch`**

In `frontend/src/lib/api.ts`, add an optional `signal` and forward it (digest lines 154-163):

```typescript
  async reverseDnsBatch(ips: string[], signal?: AbortSignal): Promise<ReverseDnsResponse> {
    const response = await this.fetchWithTimeout(
      `${API_BASE}/v1/reverse-dns`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ips }), signal },
      LOOKUP_TIMEOUT_MS
    );
    // ... unchanged body ...
  }
```

> Confirm `fetchWithTimeout` composes a passed `options.signal` with its internal timeout signal. If it overwrites `signal`, compose them with `AbortSignal.any([internal, options.signal].filter(Boolean))`. Read the real `fetchWithTimeout` and adapt.

- [ ] **Step 4: Register an AbortController + request-id guard in `resolveStandard`**

In `frontend/src/hooks/useReverseDnsLookup.ts`, make `resolveStandard` create and register an `AbortController` (mirroring `resolveStreaming`, digest lines 77-79) and a monotonic request id:

```typescript
  const resolveStandard = useCallback(async (ips: string[]) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const myId = ++requestIdRef.current;
    try {
      const data = await apiClient.reverseDnsBatch(ips, controller.signal);
      if (requestIdRef.current !== myId) return;
      setResults(data.results);
      setSummary(data.summary);
      setProgress({ completed: data.results.length, total: data.results.length });
      setState('complete');
    } catch (err) {
      if (requestIdRef.current !== myId || (err instanceof Error && err.name === 'AbortError')) return;
      setErrorMessage(err instanceof Error ? err.message : 'Reverse DNS lookup failed');
      setState('error');
    }
  }, []);
```

Add `const requestIdRef = useRef(0);` near the other refs (and bump it in `resolveStreaming` for symmetry if it lacks one).

- [ ] **Step 5: Preserve partials in `useGeofenceStream` catch**

In `frontend/src/hooks/useGeofenceStream.ts`, change the catch-block clobber (digest line 101) to a functional updater that preserves streamed partials:

```typescript
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setState((s) => ({ ...s, isStreaming: false, error: body?.message ?? body?.error ?? 'stream error' }));
    }
```

(Also change the non-OK and no-stream early clobbers at digest lines 52 and 58 to `setState((s) => ({ ...s, isStreaming: false, error }))` so prior partials/verdict survive.)

- [ ] **Step 6: Run tests (GREEN) + frontend suite**

Run: `npm --workspace=frontend run test -- src/hooks/__tests__/useReverseDnsLookup.test.ts`
Expected: PASS.
Run: `npm --workspace=frontend run test && npm --workspace=frontend run type-check`
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/lib/api.ts frontend/src/hooks/useReverseDnsLookup.ts frontend/src/hooks/useGeofenceStream.ts frontend/src/hooks/__tests__/useReverseDnsLookup.test.ts
git commit -m "fix(ui): abortable reverse-dns standard path; preserve geofence partial results"
```

---

### Final P3 verification

- [ ] **Backend + frontend suites + type-check + lint**

Run: `npm --workspace=backend run test && npm --workspace=backend run type-check`
Run: `npm --workspace=frontend run test && npm --workspace=frontend run type-check`
Run: `npm run lint`
Expected: all green.

---

## Self-Review

**Spec coverage (P3):** #30 → Task 1 (heartbeat); #31 → Task 1 (disconnect-abort threaded into `queryAll`; LLM threading is a tracked follow-up); #32 → Task 2 (guarded `raw.end` + abortable `resolveStream`); #33 → Task 3 (route passes signal) + Task 2 (reverse-dns); #34 → Task 3 (`allSettled` + `done`-in-finally); #35 → Task 3 (body-read timeout); #36 → Task 4 (watchdog); #39 → Task 4 (parse logging); #40 → Task 4 (request-id guard); #37 → Task 5 (abortable standard path + signal in `reverseDnsBatch`); #38 → Task 5 (preserve geofence partials).

**Placeholder scan:** Code steps show real code or exact edits against named digest line ranges. Three steps (Task 2 `resolveStream` internal check, Task 3 body-read timer placement, Task 5 `fetchWithTimeout` signal composition) instruct reading the real method and placing a minimal, fully-specified change — explicit "read and adapt" directives, not vague gaps. No TBD/TODO.

**Type consistency:** `queryAll(..., externalSignal?)` (Task 1) matches its new call site in streaming-lookup. `resolveStream(ips, onResult, signal?)` (Task 2) matches the route call. `GeofenceService.run(url, onEvent, externalSignal?)` (Task 3) matches the route call. `reverseDnsBatch(ips, signal?)` (Task 5) matches `resolveStandard`. `requestIdRef`/`watchdogRef` (Tasks 4/5) are internal to their hooks. The mock `EventSource` (Task 4) matches the hook's `new EventSource(url)` + `onmessage`/`onerror`/`close` usage.
