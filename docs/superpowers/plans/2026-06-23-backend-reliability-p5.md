# Backend Reliability — P5 (Operational Hardening) Plan

> Final phase of Track A. Executes the P5/ops items from
> `docs/superpowers/specs/2026-06-22-backend-reliability-design.md`.
> Subagent-driven (staged Workflow) + adversarial security review.

**Goal:** Make the service safe to run as multiple replicas and closed against
the security/ops gaps found in P0–P4: shared rate limiting, locked-down CORS,
fail-fast config validation, protected metrics, scrubbed error reporting.

**Architecture:** Two coupling hubs — `config/env.ts` and `server.ts` — force a
3-stage pipeline. Stage 1 reshapes config; Stage 2 builds independent modules in
parallel; Stage 3 wires them into the server bootstrap.

## Global Constraints (binding — the reviewer checks against these)

- **Backward compatible:** introduce NO new *required* env var. Every new var has
  a default that preserves current behavior. Zod (#49) must reproduce the EXACT
  current defaults and prod-required rules (DATABASE_URL/REDIS_URL required in
  prod; ADMIN_API_KEY ≥32 chars in prod; etc.) — never weaken a secret check.
- `config` export shape and `Config` type stay source-compatible (consumers
  unchanged).
- ESM `.js` import extensions; immutability; no secrets in logs; timing-safe key
  comparison reused (never `===` on secrets).
- Tests: vitest, Fastify `inject`. Each task ships unit tests; backend suite +
  type-check stay green; frontend suite + type-check stay green.

## Config surface (new env vars — all optional, defaulted)

| Var | Default | Issue |
|---|---|---|
| `PROXYCHECK_BASE_URL` | `https://proxycheck.io/v2` | #4 |
| `RATE_LIMIT_ALLOWLIST` | `127.0.0.1` (comma-sep) | #45 |
| `RATE_LIMIT_REDIS_ENABLED` | `true` when `REDIS_URL` present | #43/#47 |
| `CORS_ALLOWED_METHODS` | `GET,POST,OPTIONS` | #42/#48 |
| `CORS_ALLOWED_HEADERS` | `Content-Type,X-API-Key,X-Admin-Key` | #42/#48 |

`/metrics` auth reuses `ADMIN_API_KEY` (no new secret).

## Stage 1 — config foundation (`config/env.ts`) — runs first

- **#49** Convert manual validation to a Zod schema over `process.env`; parse
  once at load; on failure throw ONE aggregated, readable error (all problems
  listed). Preserve every current default + the prod-required refinements
  verbatim. Keep `export const config` shape and `export type Config`.
- **#4** Add `proxycheckBaseUrl` (`PROXYCHECK_BASE_URL`).
- **#45** Add `rateLimitAllowlist` (parsed `RATE_LIMIT_ALLOWLIST` → `string[]`).
- Add `corsAllowedMethods`/`corsAllowedHeaders` (parsed arrays) and
  `rateLimitRedisEnabled`.
- Tests: defaults preserved; prod-missing-secret throws; allowlist/methods parse.

## Stage 2 — independent modules (parallel; none touch `server.ts` or `env.ts`)

- **Rate-limit store (#43/#47, #45):** new `src/utils/redis-client.ts` — shared
  lazy `ioredis` singleton from `config.redisUrl` (mirrors CacheService options).
  Update `config/rate-limit.ts::buildGlobalRateLimitOptions` to accept an
  optional `redis` instance (pass through to `@fastify/rate-limit`’s `redis`
  option) and set `allowList` from `config.rateLimitAllowlist`. Keep the 429 body
  shape. Tests: allowlist honored; `redis` option present when enabled; falls
  back to in-memory when disabled.
- **Admin-key middleware (enables #50):** new `src/middleware/admin-key-auth.ts`
  exporting a reusable `preHandler` (extract `timingSafeCompare` + the 403 logic
  from `routes/admin.ts`). Refactor `routes/admin.ts` to import it (behavior
  identical — existing admin.test.ts must still pass). Tests: missing/wrong → 403,
  valid → pass.
- **proxycheck baseUrl (#4):** `providers/proxycheck.ts` uses `this.config.baseUrl`
  instead of the hardcoded literal; `provider-manager.ts` sets that provider’s
  `baseUrl` from `config.proxycheckBaseUrl`. Test: URL built from config.
- **Sentry scrub (#51):** `config/sentry.ts` — set `sendDefaultPii: false`
  explicitly and add a `beforeSend` that strips `authorization`, `cookie`,
  `x-api-key`, `x-admin-key` headers and query strings from `event.request`.
  Test: beforeSend removes those fields.
- **Frontend ApiError (#41):** `frontend/src/lib/api.ts` — every method throws
  `ApiError` (code + status) on non-ok, including `getSystemHealth`,
  `getProvidersHealth`, `getProviderStats` (currently plain `Error`). Test:
  non-ok health call throws `ApiError`.

## Stage 3 — server wiring (`server.ts`) — runs last, consumes Stage 1+2

- **#43/#47** Pass the shared redis client into `buildGlobalRateLimitOptions` at
  registration when `config.rateLimitRedisEnabled`.
- **#50** (a) Protect `metricsRoutes` with the admin-key `preHandler`. (b) In the
  `onResponse` metrics hook, when there is no matched route
  (`request.routeOptions?.url` is undefined) use the constant label `'unmatched'`
  instead of `request.url` (kills the high-cardinality/raw-URL leak).
- **#42/#48** Harden the `@fastify/cors` registration: explicit `methods` and
  `allowedHeaders` from config, add `maxAge`, and only enable `credentials` with
  an explicit origin allowlist (never `credentials:true` alongside `origin:true`).
- **#51** Confirm Sentry init wiring unchanged besides the scrub.
- Tests: `/metrics` → 403 without key, 200 with; unmatched route → `'unmatched'`
  label (no raw URL); CORS preflight returns the configured methods/headers.

## Security acceptance (reviewer must confirm)

- `/metrics` not world-readable; CORS never `*`+credentials; Sentry carries no
  PII/secrets; Zod did not weaken any existing required-secret rule; no secret in
  logs; rate limit shared across replicas (Redis) with localhost+allowlist skip.

## Out of scope (tracked elsewhere)

`rateLimitBurst`/`rateLimitBlockDuration` remain unused (no behavior depends on
them). Provider-wide `ProviderHttpError`/Zod rollouts are separate follow-ups.
Deploy gate `prisma migrate deploy` (P4 metadata column) is unchanged.
