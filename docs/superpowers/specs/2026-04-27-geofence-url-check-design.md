# Geofence URL Check — Design

**Date:** 2026-04-27
**Status:** Approved (pending implementation plan)

## Summary

A new feature that determines whether a given URL is geofenced — i.e. serves different content, redirects, or block pages depending on the requester's geographic region. The system fetches the URL from a server-direct baseline plus several Tor exit-node regions in parallel, then compares responses across multiple signals (final URL after redirects, status code, body hash, known block-page patterns) to produce a verdict and per-region evidence.

This feature lives alongside the existing IP Lookup, Reverse DNS, and Whois tabs and reuses the project's existing SSE streaming pattern.

## Goals

- Detect when a URL behaves differently for users in different regions.
- Surface the *evidence* (which signal diverged in which region), not just a yes/no.
- Avoid false positives caused by Tor-block pages (Cloudflare challenges, etc.).
- Keep operating cost at zero by using Tor instead of paid proxy services.

## Non-Goals

- Bypassing geofences for end-user consumption.
- Authenticated session checks (no cookie/login support).
- High-throughput scraping. This is an investigative tool, not a crawler.
- Detecting language localisation (e.g. `/en` vs `/de`) as geofencing.

## High-Level Architecture

```
Frontend (GeofencePanel)
  └── POST /api/v1/geofence/stream  (Server-Sent Events)
       └── GeofenceService (orchestrator)
             ├── DirectFetcher          (server-direct baseline, SSRF-guarded)
             └── TorFetcher × N regions (parallel, one Tor SOCKS port per region)
       └── GeofenceAnalyzer  (verdict + per-region divergence)
       └── SSE events: started → result × N → verdict → done
```

## Components

### 1. Tor Infrastructure (`docker-compose.yml`)

Tor does not allow per-stream exit-country selection on a single daemon, so a pool is required to parallelise across countries.

A pool of small Tor containers, one per supported country. Each container is configured with `ExitNodes {cc}` and `StrictNodes 1`, exposing a SOCKS5 port:

| Service  | SOCKS port | Country |
|----------|------------|---------|
| tor-us   | 9050       | US      |
| tor-gb   | 9051       | GB      |
| tor-de   | 9052       | DE      |
| tor-fr   | 9053       | FR      |
| tor-nl   | 9054       | NL      |
| tor-jp   | 9055       | JP      |
| tor-sg   | 9056       | SG      |
| tor-au   | 9057       | AU      |
| tor-ca   | 9058       | CA      |
| tor-br   | 9059       | BR      |

Default preset is the first six. The remainder are available as opt-in regions.

A backend startup health check confirms each Tor daemon has a working circuit (e.g. fetch `https://check.torproject.org` or use the Tor control port `GETINFO status/circuit-established`) before marking that region available. Unhealthy regions are excluded from `GET /regions` and from default-preset runs.

Resource budget: ~12 containers × ~40 MB RAM ≈ ~500 MB total — acceptable.

### 2. Backend Modules (`backend/src/services/geofence/`)

- **`tor-pool.ts`** — registry of `countryCode → { socksPort, healthy }`. Provides `getHealthyRegions()` and `getSocksPort(cc)`. Health check runs at startup and every 5 minutes.
- **`direct-fetcher.ts`** — baseline HTTP fetch from server egress with SSRF guard. Resolves DNS first; rejects targets in RFC1918, loopback, link-local, multicast, or `0.0.0.0/8` ranges.
- **`tor-fetcher.ts`** — fetches a URL via a specific Tor SOCKS proxy. Captures: final URL, redirect chain (manually followed, max 10 hops, no auto-follow), HTTP status, response headers, body (truncated to 64 KB), SHA-256 of full body (or of the truncated body if larger, with a `bodyTruncated` flag), time-to-first-byte, error if any. 20 s timeout per request.
- **`geofence-analyzer.ts`** — given the baseline plus N region responses, produces a verdict and a per-region divergence map. Includes the Tor-block heuristic.
- **`geofence-service.ts`** — orchestrator. For each requested region: enqueue fetch, emit an SSE `result` event on completion. When all fetches finish (or 25 s overall timeout), run the analyzer and emit `verdict` then `done`.

### 3. API Routes (`backend/src/routes/geofence.ts`)

#### `POST /api/v1/geofence/stream` (Server-Sent Events)

Request body (Zod-validated):

```ts
{
  url: string,              // http(s) only, max length 2048
  regions?: string[]        // ISO-3166-1 alpha-2 codes; defaults to preset
}
```

Validation rules:
- Scheme must be `http` or `https`.
- URL length ≤ 2048.
- No userinfo component (`user:pass@host` rejected).
- After DNS resolution of the host, the resolved IP must be public (not RFC1918, loopback, link-local, multicast, or `0.0.0.0/8`).
- `regions`, if provided, must each be present in the healthy-pool list.

SSE event sequence:

```
event: started
data: { "regions": ["direct","us","gb","de","fr","nl","jp"], "url": "..." }

event: result
data: { "region": "us", "status": 200, "finalUrl": "...", "redirectChain": [...],
        "bodyHash": "...", "bodySnippet": "...", "headers": {...},
        "ttfbMs": 1234, "torBlockHeuristic": false }

event: result
data: { "region": "de", "error": "timeout" }

... (one result event per region as it completes)

event: verdict
data: { "verdict": "geofenced" | "not_geofenced" | "inconclusive",
        "evidence": [...],
        "divergencePerRegion": { "de": ["redirect","status"], ... } }

event: done
data: {}
```

#### `GET /api/v1/geofence/regions`

Returns the list of currently healthy regions:

```json
{ "regions": [{ "code": "us", "name": "United States", "healthy": true }, ...] }
```

### 4. Frontend (`frontend/src/components/Geofence/GeofencePanel.tsx`)

- URL input, "Check geofence" button.
- "Advanced: select regions" disclosure with multi-select chips populated from `/regions`. Defaults to the six-region preset.
- Live-updating results table: `region | status | final URL | content hash (first 8 chars) | divergence flags | TTFB`.
- Verdict banner at top of results: `Geofenced ✓` (orange) / `Not geofenced` (green) / `Inconclusive` (grey) with a one-line reason.
- "View details" expander per row with full headers, redirect chain, and body snippet.
- Reuses the SSE pattern from `useStreamingLookup` — extracted into a generic stream hook or a sibling `useGeofenceStream`.
- Added as a new tab in the main app navigation.

## Data Flow

1. User submits URL plus optional region overrides.
2. Frontend opens an SSE connection to `POST /api/v1/geofence/stream`.
3. Backend validates the URL.
4. Service queries `TorPool` for healthy regions and intersects with the request's region list.
5. Backend emits `started` with the final region list and the URL.
6. Backend fires all fetches in parallel: `DirectFetcher` plus one `TorFetcher` per region.
7. Each fetch resolves to a `RegionResult` and is emitted as a `result` event immediately.
8. When all complete (or 25 s overall timeout), the analyzer runs and emits `verdict`.
9. Backend emits `done` and closes the stream.

## Verdict Logic

The analyzer compares each region's `RegionResult` against the `direct` baseline.

A region is considered **divergent** if any of the following hold:
- `finalUrl` host differs from baseline (signal: `redirect`).
- HTTP status code differs from baseline (signal: `status`).
- `bodyHash` differs from baseline (signal: `content-hash`).
- A known block-page pattern is matched in the body, e.g. HTTP 451, the string "not available in your country/region", or a known regional block template (signal: `block-page`).

A region is considered **Tor-blocked** if its response matches a Tor-block heuristic — e.g. a Cloudflare challenge page, hCaptcha, or a 403 with a `cf-ray` header and a `cf-mitigated: challenge` header. Tor-blocked regions are excluded from the geofence verdict so they don't produce false positives.

Verdict resolution:

1. If at least one *non-Tor-blocked* region is divergent → `geofenced`.
2. Else if all non-baseline regions are Tor-blocked → `inconclusive`.
3. Else → `not_geofenced`.

The response includes per-region divergence flags so the user sees *why* a region was flagged.

## Error Handling

- **Per-region fetch failure** (timeout, circuit failure, DNS error): emitted as `{ region, error }` in the stream. Does not fail the overall job.
- **Tor pool partially unhealthy at request time**: feature still works with whichever regions are healthy. UI shows a "regions unavailable" warning.
- **All Tor regions unhealthy**: `started` event includes only `direct`; verdict is `inconclusive` because there's nothing to compare.
- **SSRF protection**: `DirectFetcher` resolves DNS first and rejects targets that resolve to private/loopback/link-local/multicast IPs before opening the connection.
- **Invalid URL**: route returns HTTP 400 with a Zod validation error before opening the SSE stream.
- **Rate limiting**: reuses the existing rate-limit middleware. Bucket per-IP at 10 requests/minute for this endpoint, since each request consumes ~7 Tor circuits.

## Security Considerations

- All requests originate from server-side; no client-side proxying.
- Bodies are truncated server-side to 64 KB to bound memory.
- Body snippets returned to the frontend are limited to 1 KB and are HTML-escaped client-side before display.
- API key requirement (`REQUIRE_API_KEY`) is honoured the same way it is for the existing lookup routes.
- Tor exit-node IPs are public; nothing about Tor introduces additional inbound exposure.

## Testing Strategy

### Unit
- `geofence-analyzer.ts`: fixture response sets covering clear geofence, all-identical, all-Tor-blocked, mixed Tor-blocked + divergent.
- URL validator: schemes, length, userinfo, RFC1918 resolution.
- Tor-block heuristic patterns: Cloudflare challenge, hCaptcha, generic 403.

### Integration
- `POST /api/v1/geofence/stream` with a mocked `TorPool` and stubbed fetcher returning canned responses.
- SSE event-sequence assertions: `started → result × N → verdict → done`.
- `GET /api/v1/geofence/regions` returns only healthy regions.

### E2E (Playwright)
- `GeofencePanel` renders.
- Stream updates the table live.
- Verdict banner appears with the correct status colour.

### Manual Smoke
- A known geofenced URL (e.g. BBC iPlayer).
- A non-geofenced URL (e.g. `example.com`).

Coverage target: 80%+ on new code, matching the project baseline.

## Open Questions

None at design time. Implementation plan will surface any.

## Out of Scope (Future Work)

- Authenticated session checks (cookie jars per region).
- IPv6-only egress regions.
- Result caching (URLs change content over time; deferred until usage patterns are understood).
- Diff view between region response bodies.
- Scheduled re-checks / change alerts.
