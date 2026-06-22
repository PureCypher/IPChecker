# Track A — Backend Reliability Design Spec

- **Date:** 2026-06-22
- **Status:** Approved (design) → ready for implementation plan
- **Branch base:** `feature/whois-llm`
- **Program:** Platform redesign, Track A of 2. Track B (Frontend "Elevated Cyber-Glass") is a separate spec authored after this track's data contract is settled.
- **Provenance:** Grounded in a multi-agent diagnostic (7 subsystem finders → adversarial verification → synthesis) that surfaced **49 verified issues**. Every issue is mapped to a phase in this spec; the full register is the appendix.

---

## 1. Problem statement

The platform is functionally working but exhibits all four symptom classes the user reported. The diagnostic showed they trace to a small number of root causes, not 49 independent bugs:

- **Slowness + streaming death (same root cause):** the retry backoff `sleep()` is not abort-aware and there is no per-provider deadline race, so one slow provider (e.g. ThreatMiner worst case ≈16s) blows past the 5s global timeout and stalls the whole fan-out. The SSE stream has no heartbeat, so idle reverse proxies (nginx/ALB ~60s) silently kill it mid-lookup.
- **Slowness:** LLM analysis runs inline-synchronous on the hot path (30s timeout, no availability gate, no circuit breaker). A slow/down LLM hangs every lookup even though provider data was ready in ~5s.
- **Bad/incomplete data:** providers swallow total outages and report "success" with empty data (outage ≡ clean IP); the "25-day refresh" never re-queries and self-extends TTL (stale-forever); correlation is plain majority, not trust-weighted.
- **Errors/failures:** retry hammers non-retryable 4xx and 429 (self-inflicted bans); in-memory rate limiting + a single global `pLimit(4)` across 3 replicas make limits ~3× off and starve fan-out.
- **Security (cross-cutting):** API keys passed as `?api_key=` are logged in plaintext to stdout and forwarded to Sentry — the redacting logger exists but was never wired in.

## 2. Goals / non-goals

**Goals**
- Resolve all 49 verified issues across the six phases below.
- Establish three durable invariants (see §3) so the symptom classes cannot recur.
- Define the **data-contract changes** Track B's UI will consume (§4).
- Maintain ≥80% test coverage per phase (TDD: failing test first).

**Non-goals**
- No visual/UI redesign (Track B).
- No new threat-intel providers; no new product features.
- No change to the provider trust-rank *values* (only how they are *applied* in correlation).

## 3. Architectural shifts (the three invariants)

Every fix serves one of three invariants:

### Shift 1 — A unified, abort-aware time budget
- `sleep()` becomes abort-aware (races `setTimeout` against the signal's `abort` event, clears the timer in `finally`); `retry()` threads `options.signal` into it.
- `retry()` gains **typed retryable-error classification**: providers throw an error carrying `statusCode`/`retryable`; `retry()` bails immediately on 401/403/404/422 and honors `Retry-After` on 429 instead of blind exponential backoff.
- `queryAll` races each provider against a **per-provider deadline** and resolves with whatever has settled once the global budget elapses, marking the rest `timedOut`.
- Per-provider budget (`timeout × (retries+1) + backoff`) is sized to fit inside the global timeout; `+2000ms` providers cannot exceed the window in a single attempt.

**Invariant:** *no single provider can ever exceed the global lookup budget.*

### Shift 2 — LLM enrichment moves off the hot path
- The correlated provider record returns immediately. `analyzeIP` runs fire-and-forget behind a **circuit breaker + cached availability gate**, persists to cache when it lands, and is delivered via a later SSE event / subsequent cache hit.
- The SSE handler enriches the already-correlated record instead of re-running `lookup()`.
- LLM timeout is budgeted relative to the lookup timeout; a known-down LLM short-circuits instantly.

**Invariant:** *LLM health can never determine whether a lookup returns.*

### Shift 3 — Providers and cache become "honest"
- Each provider validates its response against a **Zod schema at the boundary**; abuse.ch / blocklist.de / Cisco Talos **throw when zero feeds/lists succeed** (outage ≠ clean). Block/CAPTCHA pages are detected explicitly.
- Real **stale-while-revalidate** caching: stop extending TTL on read, return `source: 'stale'`, fire a background re-query, let the original key expire. All cache reads return new objects (immutability).
- Correlation becomes **genuinely trust-weighted** (rank by summed/weighted trust, not count-then-trust); `calculateRiskLevel` returns `undefined` for no-signal IPs; VPN-operator fallback runs whenever `isVpn !== false`.
- Postgres fallback persists the **full** `CorrelatedIpRecord` so DB- and cache-served records are shape-equivalent.

**Invariant:** *a value in the correlated record is either real provider data or explicitly marked absent/stale — never silently fabricated.*

## 4. Contract changes (consumed by Track B)

These are the only outward-facing shape changes; Track B's UI is designed against them.

| # | Change | Surface | UI implication (Track B) |
|---|--------|---------|--------------------------|
| C1 | LLM enrichment delivered **after** the verdict | `llmAnalysis` may be `null` initially; new SSE event `llm_analysis`; record may arrive enriched on a later cache hit | "AI analysis loading…" state, then hydrate |
| C2 | `metadata.source` gains `'stale'` (distinct from `'cache'`/`'db'`/`'live'`) | REST + SSE record | "stale — refreshing" badge |
| C3 | Per-provider `timedOut` status (distinct from `success:false` error) | `metadata.providers[]` + SSE `provider_complete` | timeout chip vs. fail chip |
| C4 | Providers that fully fail now report **failure** (not empty success) | provider counts / `partialData` | "N providers unavailable" indicator |
| C5 | DB-served records carry full metadata (accuracy, warnings, partialData, counts, llmAnalysis) | REST record | consistent rendering regardless of source |

Any change to `@ipintel/shared` Zod schemas is made there first (source of truth), then consumed by backend and frontend.

## 5. Phases

Each phase is independently shippable, TDD'd, and ends green. Issue numbers (`#n`) refer to the appendix register.

### P0 — Security & quick wins (ship first)
**Objective:** stop the credential leak and land the highest-leverage low-risk fixes.
- `#46` Wire the redacting pino logger into Fastify (`redact` for `x-api-key` header + `api_key` query, URL-stripping serializer); scrub `api_key` from `request.url` before Sentry. (`backend/src/server.ts:40-42,198-209`, `backend/src/config/logger.ts`)
- `#2` Make `sleep()` abort-aware; pass `signal` into it from `retry()`. (`backend/src/utils/helpers.ts:28-30,57-64`)
- `#16` Detach `trackProviderStats` from the hot path (`void … .catch()`). (`backend/src/services/ip-lookup.ts:145-146`)
- `#15` Drop `includeLLMAnalysis` (and rework `forceRefresh`) from the request-coalescing key. (`backend/src/services/ip-lookup.ts:114`)
- `#44` Remove `ban = rateLimitBurst` so bursty clients get a recoverable 429, not a 403 hard ban. (`backend/src/server.ts:74`)
- `#28` Fix the OpenAI default model to a valid Groq model (or fail fast at startup). (`backend/src/services/llm-analysis.ts:133-137`)

**Acceptance:** no API key appears in stdout logs or Sentry payloads (asserted by test); a global abort interrupts an in-progress backoff within ~50ms.

### P1 — Provider fan-out reliability
**Objective:** enforce the global budget; stop self-inflicted bans.
- `#11` Per-provider deadline race in `queryAll` (resolve with settled results once `globalTimeoutMs` elapses; mark rest `timedOut` → contract **C3**). (`backend/src/providers/provider-manager.ts:352-370`)
- `#3` Size per-provider budget to fit the global timeout; fix `+2000ms` providers (threatminer/abuse.ch/blocklist.de/whois). (`provider-manager.ts:52-55,132-135,200-204,316-319,334-346`)
- `#12` `#13` Per-request `pLimit` inside `queryAll` (or raise `PROVIDER_CONCURRENCY` to ≥ provider count); apply rate limiting per-provider, not via a tiny shared global cap. (`provider-manager.ts:13-19,18`)
- `#1` Typed retryable-error classification in `retry()`; honor `Retry-After` on 429; never retry 401/403/404/422. (`backend/src/utils/helpers.ts:47-66` + all providers throw typed errors)

**Acceptance:** with one provider hard-stalled, `queryAll` returns within the global budget with that provider marked `timedOut` and all others intact; a 401/429 provider is hit exactly once.

### P2 — LLM enrichment out-of-band
**Objective:** LLM never blocks a lookup.
- `#14` `#23` Return the correlated record immediately; run `analyzeIP` fire-and-forget; persist to cache when done. (`backend/src/services/ip-lookup.ts:162-171,181-202`)
- `#26` Cache-hit path enriches in place instead of re-running `lookup()`; SSE handler calls `analyzeIP` on the existing record. (`ip-lookup.ts:85-87`)
- `#24` `#25` Circuit breaker + cached `isAvailable()` gate; budget the LLM timeout relative to the lookup timeout. (`backend/src/services/llm-analysis.ts:139,192-210,944-1003`)
- `#29` Single bounded retry for 429/5xx only, within the time budget. (`llm-analysis.ts:944-995,1000-1060`)
- `#27` Compute `preAnalysis`/extracted intel once; pass into both prompt-build and parse. (`llm-analysis.ts:308-313,1069-1080`)

**Acceptance:** with the LLM endpoint down, a lookup returns provider data in ≤ provider budget and `llmAnalysis` is `null` (contract **C1**); enrichment later populates cache.

### P3 — Streaming / SSE hardening
**Objective:** no silent stream death; disconnects cancel work.
- `#30` 15s heartbeat (`:heartbeat\n\n`) on streaming-lookup, guarded by `clientDisconnected`, cleared in `finally`. (`backend/src/routes/streaming-lookup.ts:71-96,150-162,198-225`)
- `#31` `AbortController` aborted on request `close`; signal threaded through `queryAll` + LLM. (`streaming-lookup.ts:80-84,150-162,208`)
- `#32` Guard `raw.end()` with `writableEnded`; abort `resolveStream` on timeout/disconnect. (`backend/src/routes/reverse-dns.ts:256-312`)
- `#33` `#35` Accept an `AbortSignal` in `GeofenceService.run` and the http-fetcher body-read loop; abort on disconnect; add a read-phase timeout. (`backend/src/routes/geofence.ts:77-99`, `backend/src/services/geofence/http-fetcher.ts:69-88`)
- `#34` Geofence `run` uses `Promise.allSettled` and always emits `done` in a `finally`. (`backend/src/services/geofence/geofence-service.ts:37-53`)
- `#36` `#39` Frontend watchdog timer in `startLookup` (reset on each message, cleared on terminal events); log raw `event.data` on parse failure. (`frontend/src/hooks/useStreamingLookup.ts:131-218,193-195`)
- `#40` Monotonic `requestId` guard so stale `onerror`/`onmessage` from a previous lookup cannot overwrite a newer one; no side effects inside `setState`. (`useStreamingLookup.ts:198-211`)
- `#37` Plumb `AbortSignal` through `reverseDnsBatch` for the standard (≤100 IP) path; add request-id guard. (`frontend/src/hooks/useReverseDnsLookup.ts:63-75,175-197`)
- `#38` Geofence error path preserves partial results via functional updater. (`frontend/src/hooks/useGeofenceStream.ts:50-53,99-101`)

**Acceptance:** an idle stream survives > proxy idle window (heartbeat asserted); client disconnect aborts in-flight provider fetches; a dropped terminal event surfaces as a timeout error, not an eternal spinner.

### P4 — Data correctness
**Objective:** honest providers, honest cache, trust-weighted correlation.
- `#6` `#7` `#5` abuse.ch / blocklist.de / Talos throw when zero feeds/lists succeed; Talos detects block/CAPTCHA (contract **C4**). (`abusesch.ts:96-116`, `blocklistde.ts:26-56`, `cisco-talos.ts:47-66`)
- `#9` Zod schema validation at each provider response boundary. (`shodan.ts:57,72-88` + peers)
- `#17` Stale-while-revalidate: stop extending TTL; mark `source:'stale'` (contract **C2**); background re-query via `executeProviderLookup`; let the key expire. (`backend/src/services/cache.ts:82-91`)
- `#22` Cache `get()` returns a new object (no in-place mutation), preserving distinct `'stale'` vs `'cache'`. (`cache.ts:87-94`)
- `#19` Trust-weighted conflict resolution (rank by summed/weighted trust). (`backend/src/services/correlation.ts:237-252`)
- `#18` `calculateRiskLevel` returns `undefined` for no-signal IPs (exclude `confidence`/`vpnProvider` from the presence check). (`correlation.ts:439`)
- `#21` Run `identifyVPNProvider` whenever `isVpn !== false`. (`correlation.ts:127-132`)
- `#20` Persist the full `CorrelatedIpRecord` in Postgres; reconstruct all fields on read (contract **C5**). (`backend/src/services/database.ts:54-82`)
- `#8` Cache the Tor exit list / blocklists in Redis with a TTL; refresh out-of-band. (`backend/src/providers/tor-project.ts:16-29`, `blocklistde.ts`)

**Acceptance:** a simulated total provider outage records a provider *failure* (not a clean negative); a no-signal IP returns `riskLevel: undefined`; a high-trust minority wins a country/ASN conflict against a low-trust majority (asserted).

### P5 — Operational & multi-replica correctness
**Objective:** correct behavior across 3 replicas; fail-fast config.
- `#43` `#47` Back both rate limiters with Redis (ioredis store for `@fastify/rate-limit`; atomic `INCR`+`EXPIRE` for the bulk limiter). (`backend/src/server.ts:70-85`, `backend/src/routes/lookup.ts:113-173,389-390`)
- `#42` `#48` CORS: never pair `credentials:true` with reflect-any; explicit localhost allowlist in dev; require & parse `CORS_ORIGIN` in prod (fail fast); document it in `.env.example`. (`server.ts:51-67`, `backend/src/config/env.ts:196`)
- `#45` Rate-limit allowlist targets the real probe source (pod CIDR / internal LB / health-path skip), not loopback behind `trustProxy`. (`server.ts:76`)
- `#49` Validate the whole config object with a Zod schema at startup; reject invalid numeric/boolean env with a fatal error. (`backend/src/utils/helpers.ts:124-152`, `env.ts`)
- `#4` ProxyCheck uses `this.config.baseUrl`. (`backend/src/providers/proxycheck.ts:16,35`)
- `#41` Centralized `ApiError` handling in the frontend `apiClient` (health/stats throw rich errors with status/code/server-detail). (`frontend/src/lib/api.ts:77-207`)
- `#50` **(found in P0 final review)** Raw `request.url` (with `?api_key=`) feeds the Prometheus `path` label on unmatched routes and is served by the **unauthenticated** `/metrics` endpoint — same credential-leak class as `#46`, different sink. Fix: `request.routeOptions?.url ?? stripSensitiveQuery(request.url)` for the label (also reduces label cardinality) **and** require auth on `/metrics`. (`backend/src/server.ts:164`, `backend/src/routes/metrics.ts`, `backend/src/utils/metrics.ts`)
- `#51` **(found in P0 final review)** Sentry's `requestDataIntegration` can attach the raw request URL+query to events independent of the scrubbed `captureException` context. Fix: add a `beforeSend` that runs `event.request.url`/`query_string` through `stripSensitiveQuery` (or disable `requestDataIntegration`), fully meeting the `#46` "no key in Sentry payloads" criterion. (`backend/src/config/sentry.ts`)

**Acceptance:** rate-limit counter is consistent across replicas (integration test against shared Redis); invalid env fails startup with a clear message; a credentialed CORS config with no origin fails fast.

## 6. Testing strategy

- **TDD per phase**, failing test first, ≥80% coverage (vitest: `vitest.config.unit.ts` / `vitest.config.integration.ts`).
- **High-value integration tests:** abort/timeout race (P1), SSE heartbeat + disconnect-abort (P3), stale-while-revalidate background refresh (P4), trust-weighted conflict resolution (P4), Redis-backed rate limit across simulated replicas (P5).
- **Contract tests:** assert the five contract changes (§4) so Track B can rely on them.
- **Security test (P0):** assert no `api_key`/`x-api-key` value appears in serialized log or Sentry payloads.

## 7. Risks & mitigations

| Risk | Mitigation |
|------|------------|
| Shared-schema changes ripple to frontend mid-track | Sequencing: Track B is built after; contract (§4) frozen at end of P4 |
| Async LLM changes user expectation | Track B designs the "AI loading" state around C1 |
| Redis now load-bearing for rate limiting | Graceful degradation: fall back to in-memory with a logged warning if Redis is unreachable |
| Per-provider deadline could truncate a legitimately slow-but-valid provider | Budget tuned so a single attempt fits; `timedOut` is surfaced, not hidden |
| Background re-query (stale-while-revalidate) could stampede on a hot key | Single-flight guard (reuse request coalescing) on the background refresh |

## 8. Rollout notes

- Phases land as independent PRs in order P0 → P5; each green before the next.
- P0 (security) is hotfix-eligible and can merge ahead independently.
- New env: document `CORS_ORIGIN`, `PROVIDER_CONCURRENCY`, `LLM_TIMEOUT_MS`, and any new budget knobs in `.env.example` (P5/`#48`).
- No DB migration required unless the Postgres full-record persistence (`#20`) changes a column type — to be confirmed in the plan against `schema.prisma`.

---

## Appendix — Full 49-issue register (by phase)

> Severity counts: 10 high, 27 medium, 12 low. Categories: errors 14, slowness 15, data 10, streaming 9, other 1.

### P0 — Security & quick wins
- `#46` **[high/errors]** API key as `?api_key=` logged in plaintext (secret leak) — `backend/src/server.ts:40-42,198-209`
- `#2` **[med/slowness]** retry backoff `sleep()` not abort-aware — `backend/src/utils/helpers.ts:28-30,57-64`
- `#16` **[med/slowness]** `trackProviderStats` awaited on hot path — `backend/src/services/ip-lookup.ts:145-146`
- `#15` **[med/slowness]** coalescing key includes `forceRefresh`/`includeLLMAnalysis` — `ip-lookup.ts:114`
- `#44` **[med/errors]** rate-limit `ban=burst` hard-bans with 403 — `server.ts:74`
- `#28` **[med/data]** invalid OpenAI default model vs default Groq endpoint — `llm-analysis.ts:133-137`

### P1 — Provider fan-out reliability
- `#10` **[high/slowness]** global timeout can't interrupt retry backoff — `helpers.ts:47-66`
- `#11` **[high/slowness]** no per-provider timeout race in `queryAll` — `provider-manager.ts:352-370`
- `#12` **[high/slowness]** single shared `pLimit` starves fan-out — `provider-manager.ts:13-19`
- `#3` **[med/slowness]** per-provider worst case ~12.5s > 5s global — `provider-manager.ts:52-55,132-135,200-204,316-319,334-346`
- `#13` **[med/slowness]** `PROVIDER_CONCURRENCY=4` → ~6 serial batches — `provider-manager.ts:18`
- `#1` **[med/errors]** `retry()` retries 429 + permanent 4xx — `helpers.ts:47-66`

### P2 — LLM enrichment out-of-band
- `#14` **[high/slowness]** LLM awaited synchronously on hot path — `ip-lookup.ts:162-171`
- `#23` **[high/slowness]** LLM blocks the provider response (dup of #14) — `ip-lookup.ts:162-165,181-202`
- `#24` **[high/slowness]** LLM timeout 30s = 6× provider timeout — `llm-analysis.ts:139,947,1003`
- `#25` **[med/slowness]** `analyzeIP` never checks `isAvailable()` — `llm-analysis.ts:192-210`
- `#26` **[med/slowness]** cache-hit re-runs full `lookup()` for LLM — `ip-lookup.ts:85-87`
- `#27` **[low/slowness]** analysis prompt/intel rebuilt every call — `llm-analysis.ts:308-313,1069-1080`
- `#29` **[low/errors]** no fast timeout-vs-error distinction in LLM HTTP — `llm-analysis.ts:944-995,1000-1060`

### P3 — Streaming / SSE hardening
- `#30` **[high/streaming]** streaming-lookup SSE has no heartbeat — `streaming-lookup.ts:71-96,150-162,198-225`
- `#31` **[med/streaming]** client disconnect never aborts work — `streaming-lookup.ts:80-84,150-162,208`
- `#32` **[med/streaming]** reverse-dns `raw.end()` twice; no cancel — `reverse-dns.ts:256-312`
- `#33` **[med/streaming]** geofence/rdns disconnect doesn't abort run — `geofence.ts:77-99`
- `#34` **[med/streaming]** geofence loses partial results if one region throws — `geofence-service.ts:37-53`
- `#35` **[med/streaming]** geofence body-read loop ignores abort/timeout — `http-fetcher.ts:69-88`
- `#36` **[med/streaming]** frontend spinner can hang forever (no watchdog) — `useStreamingLookup.ts:131-218`
- `#37` **[med/streaming]** reverse-dns `cancel()` no-op on standard path — `useReverseDnsLookup.ts:63-75,175-197`
- `#38` **[low/data]** geofence error clobbers streamed partials — `useGeofenceStream.ts:50-53,99-101`
- `#39` **[low/errors]** SSE per-message `JSON.parse` errors swallowed — `useStreamingLookup.ts:193-195`
- `#40` **[low/streaming]** stale-closure `onerror` re-runs old lookup — `useStreamingLookup.ts:198-211`

### P4 — Data correctness
- `#17` **[high/data]** 25-day refresh never re-queries (stale-forever) — `cache.ts:82-91`
- `#5` **[med/data]** Talos brittle HTML scrape → success on parse fail — `cisco-talos.ts:47-66`
- `#6` **[med/errors]** abuse.ch swallows full outage as empty success — `abusesch.ts:96-116,16-24`
- `#7` **[med/errors]** blocklist.de can't tell "not listed" from "all failed" — `blocklistde.ts:26-56`
- `#8` **[med/slowness]** Tor/blocklist lists re-downloaded every lookup — `tor-project.ts:16-29`
- `#18` **[med/data]** `calculateRiskLevel` never returns undefined — `correlation.ts:439`
- `#19` **[med/data]** voting is plain majority, not trust-weighted — `correlation.ts:237-252`
- `#20` **[med/data]** Postgres fallback returns partial records — `database.ts:54-82`
- `#9` **[low/data]** providers parse JSON without shape validation — `shodan.ts:57,72-88`
- `#21` **[low/data]** VPN fallback gated on `isVpn===true` — `correlation.ts:127-132`
- `#22` **[low/data]** cache `get()` mutates record in place — `cache.ts:87-94`

### P5 — Operational & multi-replica
- `#43` **[high/errors]** global rate limit in-memory across 3 replicas — `server.ts:70-85`
- `#42` **[med/errors]** CORS `credentials:true` + reflect-any/`origin:false` — `server.ts:51-67`
- `#47` **[med/errors]** bulk rate limiter in-memory per-replica — `lookup.ts:113-173,389-390`
- `#48` **[med/errors]** `CORS_ORIGIN` undocumented → silent prod disable — `env.ts:196`
- `#49` **[low/errors]** invalid numeric env silently coerced to defaults — `helpers.ts:124-152`
- `#45` **[low/errors]** rate-limit allowlist `127.0.0.1` ineffective behind proxy — `server.ts:76`
- `#4` **[low/other]** ProxyCheck ignores `config.baseUrl` — `proxycheck.ts:16,35`
- `#41` **[low/errors]** frontend health/stats lose server error body — `frontend/src/lib/api.ts:77-207`
