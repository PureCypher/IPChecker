# Mass Reverse DNS Resolution — Design Spec

## Summary

A new "Reverse DNS" tab that accepts up to 10,000 IPs (newline or comma-separated), resolves each to a hostname via PTR lookup, forward-confirms the result (FCrDNS), and delivers results via standard response or real-time SSE streaming depending on list size.

## Requirements

- Accept newline-separated or comma-separated lists of IPv4/IPv6 addresses
- Maximum 10,000 unique IPs per request (max applied after deduplication)
- Deduplicate input before processing
- Reject private and reserved IPs (using existing `validateAndNormalizeIp`)
- Resolve each IP to hostname(s) via DNS PTR records
- Forward-confirm each result by resolving the hostname back to an IP
- Stream results in real-time for lists >100 IPs; standard response for ≤100
- Cache results in Redis with configurable TTL (default 4 hours)
- Export results as CSV, JSON, or clipboard copy (tab-separated)
- Partial failure tolerance — one failing IP does not block others

## Non-Goals

- Full threat intelligence correlation (use existing Bulk Lookup for that)
- WHOIS data enrichment (use existing WHOIS tab)
- Recursive DNS resolution beyond PTR + A record confirmation

---

## Backend

### Route: `backend/src/routes/reverse-dns.ts`

**Standard endpoint:**

```
POST /api/v1/reverse-dns
```

- Accepts `{ ips: string[] }` body
- Each IP is validated via `validateAndNormalizeIp` from `ip-validation.ts` — private/reserved IPs are rejected with per-IP `error` status (not a whole-request 400), allowing valid IPs in the same batch to proceed
- After dedup, max 10,000 unique IPs allowed
- For lists ≤100 unique IPs: processes all and returns full response
- For lists >100 unique IPs: returns `413` with message directing to SSE endpoint
- Sets `X-Cache: HIT` / `MISS` / `PARTIAL` header based on cache ratio
- Optional API key auth (same `REQUIRE_API_KEY` behavior as other routes)

**Streaming endpoint:**

```
POST /api/v1/reverse-dns/stream
```

- Accepts `{ ips: string[] }` body (POST required — GET would exceed URL length limits for large lists)
- Uses `reply.raw` with Fastify's `reply.hijack()` pattern (same as `streaming-lookup.ts`)
- SSE events: `dns_start`, `dns_result`, `dns_complete`, `dns_error`, `heartbeat`
- Heartbeat: sends `:heartbeat\n\n` SSE comment every 15 seconds to prevent proxy/browser timeouts
- Maximum stream duration: 30 minutes (configurable via `REVERSE_DNS_STREAM_TIMEOUT_MS`, default 1800000). On timeout, sends `dns_complete` with partial summary and closes.
- Supports up to 10,000 unique IPs (after dedup)

**Rate limiting:** 10,000 IPs per minute per requester, identified by `request.ip` (matching existing `BulkRateLimiter` pattern in `lookup.ts`). Sliding window, configurable via `REVERSE_DNS_RATE_LIMIT` env var.

### Service: `backend/src/services/reverse-dns-service.ts`

Responsibilities:

1. **`resolve(ip: string)`** — Single IP resolution:
   - Check Redis cache (key: `ipintel:rdns:v1:<normalized-ip>`)
   - If miss: call `dns.promises.reverse(ip)` for PTR record(s)
   - Forward-confirmation: for the `primaryHostname` (first PTR result), call `dns.promises.resolve4(hostname)` for IPv4 input or `dns.promises.resolve6(hostname)` for native IPv6 input. For IPv4-mapped IPv6 addresses (`::ffff:x.x.x.x`), use `resolve4`.
   - `forwardConfirmed` is `true` when the `primaryHostname` forward-resolves to an IP list that includes the original queried IP. Only `primaryHostname` is checked (not all PTR hostnames) — this keeps the semantics simple and predictable.
   - `forwardResolvedIps` contains all IPs that `primaryHostname` resolves to (for transparency)
   - Record `responseTimeMs` for the DNS round-trip
   - Cache result in Redis with TTL from `REVERSE_DNS_CACHE_TTL_SECONDS` (default 14400)
   - Return `ReverseDnsResult`

2. **`resolveBatch(ips: string[])`** — Batch resolution:
   - Deduplicate input IPs
   - Use `p-limit` concurrency control (default 50 concurrent, configurable via `REVERSE_DNS_CONCURRENCY`)
   - Return array of `ReverseDnsResult`

3. **`resolveStream(ips: string[], onResult: (result: ReverseDnsResult) => void)`** — Streaming resolution:
   - Accepts a callback `onResult` that receives each `ReverseDnsResult` as it completes
   - Same dedup and `p-limit` concurrency as batch
   - Returns a `Promise<ReverseDnsSummary>` that resolves when all IPs are processed
   - The route handler is responsible for wrapping `onResult` to emit SSE `dns_result` events, and for emitting `dns_start`/`dns_complete` events itself

**DNS timeout:** 5 seconds per IP (configurable via `REVERSE_DNS_TIMEOUT_MS`).

**Error states per IP:**

| Status | Meaning |
|--------|---------|
| `resolved` | PTR record found, hostname returned |
| `no_record` | No PTR record exists for this IP |
| `timeout` | DNS query exceeded timeout |
| `error` | Other DNS error (SERVFAIL, network, invalid IP, etc.) |

### Caching

- **Store:** Redis
- **Key format:** `ipintel:rdns:v1:<normalized-ip>` (e.g., `ipintel:rdns:v1:93.184.216.34`)
- **TTL:** Configurable via `REVERSE_DNS_CACHE_TTL_SECONDS`, default `14400` (4 hours)
- **Value:** JSON-serialized `ReverseDnsResult`
- **No PostgreSQL fallback** — reverse DNS is ephemeral enough that cache-only is appropriate

### Configuration (env vars)

| Variable | Default | Description |
|----------|---------|-------------|
| `REVERSE_DNS_CACHE_TTL_SECONDS` | `14400` | Redis cache TTL for PTR results |
| `REVERSE_DNS_CONCURRENCY` | `50` | Max concurrent DNS queries |
| `REVERSE_DNS_TIMEOUT_MS` | `5000` | Per-IP DNS query timeout |
| `REVERSE_DNS_RATE_LIMIT` | `10000` | Max IPs per minute per requester |
| `REVERSE_DNS_MAX_IPS` | `10000` | Max unique IPs per request (after dedup) |
| `REVERSE_DNS_STREAM_TIMEOUT_MS` | `1800000` | Max SSE stream duration (30 min) |

---

## Shared Types

### `shared/src/types.ts` (additions)

```typescript
// Request — note: IPs are further validated by validateAndNormalizeIp in the route
ReverseDnsRequestSchema = z.object({
  ips: z.array(z.string()).min(1).max(50000), // generous raw limit; dedup + validation applied server-side
});

// Per-IP result
ReverseDnsResultSchema = z.object({
  ip: z.string(),
  hostnames: z.array(z.string()).nullable(),         // All PTR records (null if none)
  primaryHostname: z.string().nullable(),             // First PTR hostname (convenience)
  forwardConfirmed: z.boolean(),                      // Does primaryHostname resolve back to this IP?
  forwardResolvedIps: z.array(z.string()).nullable(), // IPs that primaryHostname resolves to
  status: z.enum(['resolved', 'no_record', 'timeout', 'error']),
  error: z.string().optional(),                       // Error message if status is error/timeout
  responseTimeMs: z.number(),
  cached: z.boolean(),
});

// Batch response
ReverseDnsResponseSchema = z.object({
  results: z.array(ReverseDnsResultSchema),
  summary: z.object({
    total: z.number(),
    resolved: z.number(),
    noRecord: z.number(),
    timedOut: z.number(),       // DNS timeout failures (infrastructure issues)
    errored: z.number(),        // Other DNS errors (SERVFAIL, invalid IP, etc.)
    cached: z.number(),
    processingTimeMs: z.number(),
  }),
});
```

### SSE Event Types

| Event | Payload |
|-------|---------|
| `dns_start` | `{ total: number, deduplicated: number }` |
| `dns_result` | `ReverseDnsResult` (single IP) |
| `dns_complete` | `ReverseDnsSummary` |
| `dns_error` | `{ message: string }` |
| `:heartbeat` | SSE comment (no payload), every 15 seconds |

---

## Frontend

### Tab: "Reverse DNS"

New tab added to `App.tsx` tab list between "WHOIS" and "Dashboard".

### Component: `frontend/src/components/ReverseDns/ReverseDnsPanel.tsx`

**Input area:**
- Textarea for pasting IPs (newline or comma-separated)
- IP count indicator showing parsed/deduplicated count
- "Resolve" button (disabled if no valid IPs or >10,000 after dedup)
- Clear button

**Results area:**
- Progress bar during streaming (X / total resolved)
- Sortable, filterable table with columns:
  - IP Address
  - Hostname(s)
  - Forward Confirmed (checkmark/cross icon)
  - Status (resolved/no_record/timeout/error)
  - Response Time
  - Cached (indicator)
- Summary stats bar: total, resolved, no record, timed out, errored, cached
- Filter toggles: show all / resolved only / failed only

**Export:**
- CSV export (IP, Hostname, Forward Confirmed, Status, Response Time)
- JSON export (full result objects)
- Clipboard copy (tab-separated: IP → Hostname → Confirmed)
- New `ReverseDnsExport.tsx` component (existing `ExportButton.tsx` is coupled to `CorrelatedIpRecord`)

### Hook: `frontend/src/hooks/useReverseDnsLookup.ts`

- Accepts parsed IP array
- Auto-selects mode: standard POST for ≤100 IPs, SSE stream for >100
- Manages state: `idle`, `resolving`, `complete`, `error`
- Exposes: `results[]`, `summary`, `progress`, `resolve()`, `cancel()`, `reset()`
- Uses `AbortController` for cancellation

### API Client Addition: `frontend/src/lib/api.ts`

- `reverseDnsBatch(ips: string[])` — POST `/api/v1/reverse-dns`
- SSE connection handled directly in the hook (same pattern as `useStreamingLookup`)

---

## File Inventory

### New Files

| File | Purpose |
|------|---------|
| `backend/src/routes/reverse-dns.ts` | Route handlers (standard + SSE) |
| `backend/src/services/reverse-dns-service.ts` | DNS resolution logic + caching |
| `frontend/src/components/ReverseDns/ReverseDnsPanel.tsx` | Main tab component |
| `frontend/src/components/ReverseDns/ReverseDnsExport.tsx` | Export (CSV/JSON/clipboard) |
| `frontend/src/hooks/useReverseDnsLookup.ts` | State management hook |

### Modified Files

| File | Change |
|------|--------|
| `shared/src/types.ts` | Add ReverseDns schemas |
| `backend/src/server.ts` | Register reverse-dns routes |
| `backend/src/config/env.ts` | Add REVERSE_DNS_* env vars |
| `frontend/src/App.tsx` | Add Reverse DNS tab |
| `frontend/src/lib/api.ts` | Add `reverseDnsBatch()` method |
| `.env.example` | Add REVERSE_DNS_* env var documentation |

---

## Testing Strategy

### Unit Tests
- `reverse-dns-service.test.ts`: mock `dns.promises.reverse` and `dns.promises.resolve4`/`resolve6`, test all status paths (resolved, no_record, timeout, error), forward-confirmation logic (including IPv4-mapped IPv6), caching behavior, deduplication
- Input parsing/validation logic (private IP rejection, normalization)

### Integration Tests
- Route tests with mocked `dns.promises` at module boundary (not live DNS — avoids CI flakiness)
- Rate limiting enforcement
- Cache hit/miss behavior with `X-Cache` header verification
- SSE event sequence correctness (start → results → complete)
- Heartbeat emission during slow batches

### E2E Tests
- Paste IPs → see results populate
- Export CSV/JSON/clipboard
- Cancel mid-stream
- Error display for invalid input
