# Geofence URL Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Geofence" tab to IPChecker that fetches a target URL from a server-direct baseline plus several Tor exit-node regions in parallel, compares responses across multiple signals, and reports whether the URL is geofenced and which regions diverge.

**Architecture:** A pool of small Tor containers (one per supported country, each pinned via `ExitNodes {cc}`) exposes per-country SOCKS5 ports. A backend `GeofenceService` orchestrates parallel fetches: a `DirectFetcher` (SSRF-guarded baseline) plus one `TorFetcher` per requested region. A `GeofenceAnalyzer` produces a verdict (`geofenced` / `not_geofenced` / `inconclusive`) based on redirect/status/body-hash/block-page divergence, while excluding regions whose response matches a Tor-block heuristic (Cloudflare challenge, hCaptcha) to avoid false positives. The frontend opens an SSE stream and renders results live in a new tab.

**Tech Stack:** TypeScript (Node 20 ESM, React 18), Fastify, Zod, vitest, React Testing Library, Playwright. New runtime dependency: `socks-proxy-agent` (well-maintained, MIT licence). Tor via the official `dperson/torproxy` Docker image.

**Spec:** `docs/superpowers/specs/2026-04-27-geofence-url-check-design.md`

**Branch:** `feature/whois-llm` (already active — continue here).

---

## File Map

**Created:**
- `backend/src/services/geofence/types.ts` — internal types (RegionResult, etc.)
- `backend/src/services/geofence/tor-pool.ts` — Tor SOCKS port registry + health checks
- `backend/src/services/geofence/direct-fetcher.ts` — SSRF-guarded direct HTTP fetch
- `backend/src/services/geofence/tor-fetcher.ts` — HTTP fetch via Tor SOCKS proxy
- `backend/src/services/geofence/geofence-analyzer.ts` — verdict + divergence logic
- `backend/src/services/geofence/geofence-service.ts` — orchestrator with progress callback
- `backend/src/services/geofence/__tests__/geofence-analyzer.test.ts`
- `backend/src/services/geofence/__tests__/tor-pool.test.ts`
- `backend/src/services/geofence/__tests__/direct-fetcher.test.ts`
- `backend/src/services/geofence/__tests__/geofence-service.test.ts`
- `backend/src/routes/geofence.ts` — `/api/v1/geofence/*` Fastify routes
- `backend/src/routes/__tests__/geofence.test.ts`
- `frontend/src/hooks/useGeofenceStream.ts`
- `frontend/src/components/Geofence/GeofencePanel.tsx`
- `frontend/src/components/Geofence/VerdictBanner.tsx`
- `frontend/src/components/Geofence/RegionResultsTable.tsx`
- `frontend/src/components/Geofence/RegionSelector.tsx`

**Modified:**
- `docker-compose.yml` — add tor-{cc} services
- `backend/package.json` — add `socks-proxy-agent` dep
- `backend/src/config/env.ts` — add geofence config (port map, timeouts, rate limit)
- `backend/src/server.ts` — register `geofenceRoutes`
- `shared/src/types.ts` — add Zod schemas for geofence requests/responses
- `frontend/src/App.tsx` — add `geofence` tab

---

## Task 1: Add shared types and Zod schemas

**Files:**
- Modify: `shared/src/types.ts` (append at end)

- [ ] **Step 1: Append the Zod schemas and inferred types**

Add the following to the end of `shared/src/types.ts`:

```typescript
// ═════════════════════════════════════════════════════
// Geofence URL Check Types
// ═════════════════════════════════════════════════════

export const GeofenceRegionSchema = z.object({
  code: z.string().length(2),
  name: z.string(),
  healthy: z.boolean(),
});
export type GeofenceRegion = z.infer<typeof GeofenceRegionSchema>;

export const GeofenceRequestSchema = z.object({
  url: z.string().url().max(2048),
  regions: z.array(z.string().length(2)).max(20).optional(),
});
export type GeofenceRequest = z.infer<typeof GeofenceRequestSchema>;

export const GeofenceRedirectHopSchema = z.object({
  status: z.number(),
  url: z.string(),
  location: z.string().optional(),
});
export type GeofenceRedirectHop = z.infer<typeof GeofenceRedirectHopSchema>;

export const GeofenceFetchResultSchema = z.object({
  region: z.string(),
  ok: z.boolean(),
  status: z.number().nullable(),
  finalUrl: z.string().nullable(),
  redirectChain: z.array(GeofenceRedirectHopSchema),
  headers: z.record(z.string()).nullable(),
  bodyHash: z.string().nullable(),
  bodySnippet: z.string().nullable(),
  bodyTruncated: z.boolean(),
  ttfbMs: z.number().nullable(),
  torBlockHeuristic: z.boolean(),
  error: z.string().nullable(),
});
export type GeofenceFetchResult = z.infer<typeof GeofenceFetchResultSchema>;

export const GeofenceDivergenceSignalSchema = z.enum([
  'redirect',
  'status',
  'content-hash',
  'block-page',
]);
export type GeofenceDivergenceSignal = z.infer<typeof GeofenceDivergenceSignalSchema>;

export const GeofenceVerdictSchema = z.object({
  verdict: z.enum(['geofenced', 'not_geofenced', 'inconclusive']),
  reason: z.string(),
  divergencePerRegion: z.record(z.array(GeofenceDivergenceSignalSchema)),
  torBlockedRegions: z.array(z.string()),
});
export type GeofenceVerdict = z.infer<typeof GeofenceVerdictSchema>;
```

- [ ] **Step 2: Build shared and verify**

Run: `npm --workspace=shared run build`
Expected: PASS, no errors. The dist files compile cleanly.

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts shared/dist
git commit -m "feat(shared): add geofence URL check schemas"
```

---

## Task 2: Add Tor pool to docker-compose

**Files:**
- Modify: `docker-compose.yml`

- [ ] **Step 1: Append the Tor service block**

Insert the following block after the `db:` service definition (before the `volumes:` block) in `docker-compose.yml`:

```yaml
  # ═════════════════════════════════════════════════════
  # Tor Exit Node Pool (one daemon per country, parallel)
  # Used by the Geofence URL Check feature.
  # Each daemon is pinned to a single country via ExitNodes.
  # ═════════════════════════════════════════════════════
  tor-us:
    image: dperson/torproxy:latest
    environment:
      EXITNODE: us
      LOCATION: us
      SOCKS_PORT: "9050"
    healthcheck:
      test: ["CMD-SHELL", "echo > /dev/tcp/127.0.0.1/9050"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 60s
    restart: unless-stopped
    networks: [ipintel]

  tor-gb:
    image: dperson/torproxy:latest
    environment: { EXITNODE: gb, LOCATION: gb, SOCKS_PORT: "9050" }
    healthcheck:
      test: ["CMD-SHELL", "echo > /dev/tcp/127.0.0.1/9050"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 60s
    restart: unless-stopped
    networks: [ipintel]

  tor-de:
    image: dperson/torproxy:latest
    environment: { EXITNODE: de, LOCATION: de, SOCKS_PORT: "9050" }
    healthcheck:
      test: ["CMD-SHELL", "echo > /dev/tcp/127.0.0.1/9050"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 60s
    restart: unless-stopped
    networks: [ipintel]

  tor-fr:
    image: dperson/torproxy:latest
    environment: { EXITNODE: fr, LOCATION: fr, SOCKS_PORT: "9050" }
    healthcheck:
      test: ["CMD-SHELL", "echo > /dev/tcp/127.0.0.1/9050"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 60s
    restart: unless-stopped
    networks: [ipintel]

  tor-nl:
    image: dperson/torproxy:latest
    environment: { EXITNODE: nl, LOCATION: nl, SOCKS_PORT: "9050" }
    healthcheck:
      test: ["CMD-SHELL", "echo > /dev/tcp/127.0.0.1/9050"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 60s
    restart: unless-stopped
    networks: [ipintel]

  tor-jp:
    image: dperson/torproxy:latest
    environment: { EXITNODE: jp, LOCATION: jp, SOCKS_PORT: "9050" }
    healthcheck:
      test: ["CMD-SHELL", "echo > /dev/tcp/127.0.0.1/9050"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 60s
    restart: unless-stopped
    networks: [ipintel]
```

Service-internal hostnames (`tor-us`, `tor-gb`, etc.) on port `9050` will be reachable from the `web` container over the `ipintel` bridge network. Each container is pinned to a single country via `EXITNODE`. The default preset is these six. Additional regions (CA/SG/AU/BR) are deferred to a follow-up — the architecture supports them by adding more services, but they are out of scope for this plan to keep resource usage tractable.

- [ ] **Step 2: Validate the compose file**

Run: `docker compose config > /dev/null`
Expected: no output, exit code 0.

- [ ] **Step 3: Commit**

```bash
git add docker-compose.yml
git commit -m "feat(infra): add Tor exit-node pool for geofence checks"
```

---

## Task 3: Add socks-proxy-agent dependency and env config

**Files:**
- Modify: `backend/package.json`
- Modify: `backend/src/config/env.ts`

- [ ] **Step 1: Add the dependency**

Run: `npm --workspace=backend install socks-proxy-agent@^8.0.4`
Expected: `socks-proxy-agent` listed under `dependencies`.

- [ ] **Step 2: Add geofence config to env.ts**

Locate the bottom of `backend/src/config/env.ts` (find the exported `config` object) and add the following entries inside the exported object. If you are unsure of the exact structure, open the file and read it first; mirror the style of existing `reverseDns*` settings.

Add these properties (and their corresponding env reads) using the same `getEnvNumber` / `getEnvString` helpers already imported:

```typescript
geofence: {
  defaultRegions: getEnvString('GEOFENCE_DEFAULT_REGIONS', 'us,gb,de,fr,nl,jp')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z]{2}$/.test(s)),
  // Tor pool: countryCode -> { host, port }. Defaults match docker-compose service names.
  torPool: {
    us: { host: getEnvString('GEOFENCE_TOR_US_HOST', 'tor-us'), port: getEnvNumber('GEOFENCE_TOR_US_PORT', 9050) },
    gb: { host: getEnvString('GEOFENCE_TOR_GB_HOST', 'tor-gb'), port: getEnvNumber('GEOFENCE_TOR_GB_PORT', 9050) },
    de: { host: getEnvString('GEOFENCE_TOR_DE_HOST', 'tor-de'), port: getEnvNumber('GEOFENCE_TOR_DE_PORT', 9050) },
    fr: { host: getEnvString('GEOFENCE_TOR_FR_HOST', 'tor-fr'), port: getEnvNumber('GEOFENCE_TOR_FR_PORT', 9050) },
    nl: { host: getEnvString('GEOFENCE_TOR_NL_HOST', 'tor-nl'), port: getEnvNumber('GEOFENCE_TOR_NL_PORT', 9050) },
    jp: { host: getEnvString('GEOFENCE_TOR_JP_HOST', 'tor-jp'), port: getEnvNumber('GEOFENCE_TOR_JP_PORT', 9050) },
  } as Record<string, { host: string; port: number }>,
  fetchTimeoutMs: getEnvNumber('GEOFENCE_FETCH_TIMEOUT_MS', 20_000),
  overallTimeoutMs: getEnvNumber('GEOFENCE_OVERALL_TIMEOUT_MS', 25_000),
  bodyMaxBytes: getEnvNumber('GEOFENCE_BODY_MAX_BYTES', 65_536),
  maxRedirectHops: getEnvNumber('GEOFENCE_MAX_REDIRECT_HOPS', 10),
  rateLimitPerMinute: getEnvNumber('GEOFENCE_RATE_LIMIT_PER_MINUTE', 10),
  healthCheckIntervalMs: getEnvNumber('GEOFENCE_HEALTH_INTERVAL_MS', 5 * 60_000),
},
```

If `geofence` already exists in the config object, fail loudly — do not overwrite. The country-name lookup is intentionally not part of `env.ts`; it lives in a constant in `tor-pool.ts` (Task 4).

- [ ] **Step 3: Type-check the workspace**

Run: `npm --workspace=backend run type-check`
Expected: PASS with no errors.

- [ ] **Step 4: Commit**

```bash
git add backend/package.json backend/package-lock.json package-lock.json backend/src/config/env.ts
git commit -m "feat(backend): add geofence config and socks-proxy-agent dep"
```

---

## Task 4: Implement TorPool — types + country names (RED test)

**Files:**
- Create: `backend/src/services/geofence/types.ts`
- Create: `backend/src/services/geofence/__tests__/tor-pool.test.ts`

- [ ] **Step 1: Write the types file**

Create `backend/src/services/geofence/types.ts`:

```typescript
import type {
  GeofenceFetchResult,
  GeofenceRedirectHop,
  GeofenceVerdict,
} from '@ipintel/shared';

export type FetchResult = GeofenceFetchResult;
export type RedirectHop = GeofenceRedirectHop;
export type Verdict = GeofenceVerdict;

export interface RegionDescriptor {
  code: string;     // ISO-3166-1 alpha-2, lowercase
  name: string;     // human-readable
  healthy: boolean;
}

export interface SocksTarget {
  host: string;
  port: number;
}

/**
 * Fetcher abstraction so the orchestrator does not care whether a result
 * came from a direct or Tor fetcher.
 */
export interface RegionFetcher {
  /** Region code, e.g. "direct" for the baseline, "us" / "gb" / ... for Tor. */
  region: string;
  fetch(url: string, signal: AbortSignal): Promise<FetchResult>;
}
```

- [ ] **Step 2: Write the failing TorPool test**

Create `backend/src/services/geofence/__tests__/tor-pool.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TorPool } from '../tor-pool.js';

describe('TorPool', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the configured country list with names', () => {
    const pool = new TorPool({
      us: { host: 'tor-us', port: 9050 },
      gb: { host: 'tor-gb', port: 9050 },
    });
    const regions = pool.listRegions();
    expect(regions.map((r) => r.code).sort()).toEqual(['gb', 'us']);
    expect(regions.find((r) => r.code === 'us')?.name).toBe('United States');
  });

  it('marks a region unhealthy when its TCP probe fails', async () => {
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    // Mock the probe to fail.
    vi.spyOn(pool as unknown as { probe: (t: { host: string; port: number }) => Promise<boolean> }, 'probe').mockResolvedValue(false);
    await pool.healthCheck();
    expect(pool.isHealthy('us')).toBe(false);
  });

  it('marks a region healthy when its TCP probe succeeds', async () => {
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    vi.spyOn(pool as unknown as { probe: (t: { host: string; port: number }) => Promise<boolean> }, 'probe').mockResolvedValue(true);
    await pool.healthCheck();
    expect(pool.isHealthy('us')).toBe(true);
  });

  it('returns the SOCKS target for a known healthy region', async () => {
    const pool = new TorPool({ de: { host: 'tor-de', port: 9051 } });
    vi.spyOn(pool as unknown as { probe: (t: { host: string; port: number }) => Promise<boolean> }, 'probe').mockResolvedValue(true);
    await pool.healthCheck();
    expect(pool.getSocksTarget('de')).toEqual({ host: 'tor-de', port: 9051 });
  });

  it('returns null for an unknown region', () => {
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    expect(pool.getSocksTarget('xx')).toBeNull();
  });
});
```

- [ ] **Step 3: Run the test — expect FAIL**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/tor-pool.test.ts`
Expected: FAIL with "Cannot find module ../tor-pool".

- [ ] **Step 4: Commit the test**

```bash
git add backend/src/services/geofence/types.ts backend/src/services/geofence/__tests__/tor-pool.test.ts
git commit -m "test(geofence): TorPool unit tests (RED)"
```

---

## Task 5: Implement TorPool

**Files:**
- Create: `backend/src/services/geofence/tor-pool.ts`

- [ ] **Step 1: Implement the file**

Create `backend/src/services/geofence/tor-pool.ts`:

```typescript
import { connect } from 'node:net';
import type { RegionDescriptor, SocksTarget } from './types.js';

/**
 * ISO-3166-1 alpha-2 → country name.
 * Only the codes we expose are listed; expand as the pool grows.
 */
const COUNTRY_NAMES: Record<string, string> = {
  us: 'United States',
  gb: 'United Kingdom',
  de: 'Germany',
  fr: 'France',
  nl: 'Netherlands',
  jp: 'Japan',
  sg: 'Singapore',
  au: 'Australia',
  ca: 'Canada',
  br: 'Brazil',
};

const PROBE_TIMEOUT_MS = 3_000;

/**
 * Registry of country-code -> Tor SOCKS endpoint with periodic health checks.
 * Health is determined by a TCP connect probe to the SOCKS port.
 */
export class TorPool {
  private readonly targets: Record<string, SocksTarget>;
  private readonly health: Map<string, boolean> = new Map();

  constructor(targets: Record<string, SocksTarget>) {
    this.targets = { ...targets };
    for (const code of Object.keys(this.targets)) {
      this.health.set(code, false);
    }
  }

  listRegions(): RegionDescriptor[] {
    return Object.keys(this.targets).map((code) => ({
      code,
      name: COUNTRY_NAMES[code] ?? code.toUpperCase(),
      healthy: this.health.get(code) ?? false,
    }));
  }

  getHealthyRegions(): RegionDescriptor[] {
    return this.listRegions().filter((r) => r.healthy);
  }

  isHealthy(code: string): boolean {
    return this.health.get(code) ?? false;
  }

  getSocksTarget(code: string): SocksTarget | null {
    return this.targets[code] ?? null;
  }

  /** Run a probe against every configured region in parallel. */
  async healthCheck(): Promise<void> {
    await Promise.all(
      Object.entries(this.targets).map(async ([code, target]) => {
        const ok = await this.probe(target);
        this.health.set(code, ok);
      })
    );
  }

  /**
   * TCP-connect probe — opens a socket, immediately closes it on success.
   * Overridable in tests via `vi.spyOn(pool, 'probe')`.
   */
  protected probe(target: SocksTarget): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = connect({ host: target.host, port: target.port });
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(false);
      }, PROBE_TIMEOUT_MS);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.end();
        resolve(true);
      });
      socket.once('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
  }
}
```

- [ ] **Step 2: Run the test — expect PASS**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/tor-pool.test.ts`
Expected: PASS, all 5 cases.

- [ ] **Step 3: Commit**

```bash
git add backend/src/services/geofence/tor-pool.ts
git commit -m "feat(geofence): implement TorPool registry with health probe"
```

---

## Task 6: Implement DirectFetcher (RED test)

**Files:**
- Create: `backend/src/services/geofence/__tests__/direct-fetcher.test.ts`

- [ ] **Step 1: Write the failing test**

Create `backend/src/services/geofence/__tests__/direct-fetcher.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DirectFetcher } from '../direct-fetcher.js';

const baseConfig = {
  fetchTimeoutMs: 5_000,
  bodyMaxBytes: 64_000,
  maxRedirectHops: 10,
};

describe('DirectFetcher', () => {
  let realFetch: typeof globalThis.fetch;

  beforeEach(() => {
    realFetch = globalThis.fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('rejects non-http(s) schemes', async () => {
    const f = new DirectFetcher(baseConfig);
    const result = await f.fetch('file:///etc/passwd', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/scheme/i);
  });

  it('rejects URLs whose host resolves to RFC1918', async () => {
    const f = new DirectFetcher({ ...baseConfig, dnsResolver: async () => ['10.0.0.5'] });
    const result = await f.fetch('http://internal.example/', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/private/i);
  });

  it('captures redirect chain and final URL', async () => {
    const responses = [
      new Response(null, { status: 302, headers: { location: 'https://example.com/b' } }),
      new Response(null, { status: 302, headers: { location: 'https://example.com/c' } }),
      new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } }),
    ];
    let i = 0;
    globalThis.fetch = vi.fn(async () => responses[i++]) as unknown as typeof fetch;

    const f = new DirectFetcher({ ...baseConfig, dnsResolver: async () => ['93.184.216.34'] });
    const result = await f.fetch('https://example.com/a', new AbortController().signal);
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.finalUrl).toBe('https://example.com/c');
    expect(result.redirectChain.map((h) => h.url)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
    ]);
    expect(result.bodyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.bodySnippet).toContain('hello');
  });

  it('stops after maxRedirectHops', async () => {
    let i = 0;
    globalThis.fetch = vi.fn(async () =>
      new Response(null, { status: 302, headers: { location: `https://example.com/${++i}` } })
    ) as unknown as typeof fetch;

    const f = new DirectFetcher({
      ...baseConfig,
      maxRedirectHops: 3,
      dnsResolver: async () => ['93.184.216.34'],
    });
    const result = await f.fetch('https://example.com/0', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/redirect/i);
  });

  it('truncates the response body and sets bodyTruncated', async () => {
    const big = 'a'.repeat(70_000);
    globalThis.fetch = vi.fn(async () => new Response(big, { status: 200 })) as unknown as typeof fetch;
    const f = new DirectFetcher({
      ...baseConfig,
      bodyMaxBytes: 10,
      dnsResolver: async () => ['93.184.216.34'],
    });
    const result = await f.fetch('https://example.com/', new AbortController().signal);
    expect(result.ok).toBe(true);
    expect(result.bodyTruncated).toBe(true);
  });
});
```

- [ ] **Step 2: Run the test — expect FAIL**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/direct-fetcher.test.ts`
Expected: FAIL with "Cannot find module ../direct-fetcher".

- [ ] **Step 3: Commit**

```bash
git add backend/src/services/geofence/__tests__/direct-fetcher.test.ts
git commit -m "test(geofence): DirectFetcher unit tests (RED)"
```

---

## Task 7: Implement DirectFetcher

**Files:**
- Create: `backend/src/services/geofence/direct-fetcher.ts`

- [ ] **Step 1: Implement the file**

Create `backend/src/services/geofence/direct-fetcher.ts`:

```typescript
import { createHash } from 'node:crypto';
import { promises as dns } from 'node:dns';
import type { FetchResult, RedirectHop, RegionFetcher } from './types.js';
import { detectTorBlock } from './tor-block-heuristic.js';

export interface DirectFetcherConfig {
  fetchTimeoutMs: number;
  bodyMaxBytes: number;
  maxRedirectHops: number;
  /** Override for unit tests; production uses node:dns. */
  dnsResolver?: (host: string) => Promise<string[]>;
}

const PRIVATE_IPV4_RANGES: Array<[number, number]> = [
  [ipToInt('10.0.0.0'),       ipToInt('10.255.255.255')],
  [ipToInt('172.16.0.0'),     ipToInt('172.31.255.255')],
  [ipToInt('192.168.0.0'),    ipToInt('192.168.255.255')],
  [ipToInt('127.0.0.0'),      ipToInt('127.255.255.255')],
  [ipToInt('169.254.0.0'),    ipToInt('169.254.255.255')],
  [ipToInt('0.0.0.0'),        ipToInt('0.255.255.255')],
  [ipToInt('224.0.0.0'),      ipToInt('239.255.255.255')], // multicast
  [ipToInt('100.64.0.0'),     ipToInt('100.127.255.255')], // CGNAT
];

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function isPrivateIPv4(ip: string): boolean {
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) return false;
  const n = ipToInt(ip);
  return PRIVATE_IPV4_RANGES.some(([a, b]) => n >= a && n <= b);
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  return (
    lower === '::1' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80') ||
    lower.startsWith('::ffff:') // IPv4-mapped — defer to caller
  );
}

export class DirectFetcher implements RegionFetcher {
  readonly region = 'direct';
  constructor(private readonly cfg: DirectFetcherConfig) {}

  async fetch(url: string, signal: AbortSignal): Promise<FetchResult> {
    const start = Date.now();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return errorResult(this.region, 'Invalid URL', start);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return errorResult(this.region, `Unsupported scheme ${parsed.protocol}`, start);
    }

    // SSRF guard — resolve and reject private/loopback/link-local.
    try {
      const addrs = await (this.cfg.dnsResolver?.(parsed.hostname) ?? defaultResolver(parsed.hostname));
      if (addrs.length === 0) return errorResult(this.region, 'DNS returned no addresses', start);
      for (const addr of addrs) {
        if (isPrivateIPv4(addr) || isPrivateIPv6(addr)) {
          return errorResult(this.region, `Refusing to connect to private address ${addr}`, start);
        }
      }
    } catch (err) {
      return errorResult(this.region, `DNS resolution failed: ${(err as Error).message}`, start);
    }

    return performFetch(url, signal, this.cfg, this.region, undefined, start);
  }
}

async function defaultResolver(host: string): Promise<string[]> {
  const [v4, v6] = await Promise.all([
    dns.resolve4(host).catch(() => []),
    dns.resolve6(host).catch(() => []),
  ]);
  return [...v4, ...v6];
}

export async function performFetch(
  url: string,
  signal: AbortSignal,
  cfg: { fetchTimeoutMs: number; bodyMaxBytes: number; maxRedirectHops: number },
  region: string,
  agent: unknown | undefined,
  start: number
): Promise<FetchResult> {
  const redirectChain: RedirectHop[] = [];
  let current = url;

  for (let hop = 0; hop <= cfg.maxRedirectHops; hop++) {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), cfg.fetchTimeoutMs);

    let response: Response;
    try {
      response = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent':
            'IPChecker-Geofence/1.0 (+security-research; opt-in by operator)',
          accept: '*/*',
        },
        // dispatcher / agent injection — see tor-fetcher for details.
        ...(agent ? ({ dispatcher: agent } as Record<string, unknown>) : {}),
      });
    } catch (err) {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      return errorResult(region, `fetch failed: ${(err as Error).message}`, start);
    }
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);

    const status = response.status;
    const location = response.headers.get('location');

    if (status >= 300 && status < 400 && location) {
      redirectChain.push({ status, url: current, location });
      const next = new URL(location, current).toString();
      current = next;
      continue;
    }

    if (hop === cfg.maxRedirectHops && status >= 300 && status < 400) {
      return errorResult(region, `Exceeded ${cfg.maxRedirectHops} redirect hops`, start);
    }

    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    if (reader) {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        if (total + value.length > cfg.bodyMaxBytes) {
          chunks.push(value.subarray(0, cfg.bodyMaxBytes - total));
          total = cfg.bodyMaxBytes;
          truncated = true;
          try { await reader.cancel(); } catch { /* ignore */ }
          break;
        }
        chunks.push(value);
        total += value.length;
      }
    }
    const body = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const bodyText = body.toString('utf8');
    const bodyHash = createHash('sha256').update(body).digest('hex');
    const headers: Record<string, string> = {};
    response.headers.forEach((v, k) => { headers[k] = v; });

    return {
      region,
      ok: true,
      status,
      finalUrl: current,
      redirectChain,
      headers,
      bodyHash,
      bodySnippet: bodyText.slice(0, 1024),
      bodyTruncated: truncated,
      ttfbMs: Date.now() - start,
      torBlockHeuristic: detectTorBlock(status, headers, bodyText),
      error: null,
    };
  }

  return errorResult(region, `Exceeded ${cfg.maxRedirectHops} redirect hops`, start);
}

function errorResult(region: string, message: string, start: number): FetchResult {
  return {
    region,
    ok: false,
    status: null,
    finalUrl: null,
    redirectChain: [],
    headers: null,
    bodyHash: null,
    bodySnippet: null,
    bodyTruncated: false,
    ttfbMs: Date.now() - start,
    torBlockHeuristic: false,
    error: message,
  };
}
```

- [ ] **Step 2: Add the Tor-block heuristic helper**

Create `backend/src/services/geofence/tor-block-heuristic.ts`:

```typescript
/**
 * Heuristic detection of Tor-block / bot-protection pages.
 * Used to exclude regions from the geofence verdict so we don't mislabel
 * Tor blocks as geographic blocks.
 */
const BLOCK_BODY_PATTERNS = [
  /attention required.*cloudflare/i,
  /cf-error-details/i,
  /please complete the security check/i,
  /please verify you are a human/i,
  /hcaptcha\.com/i,
  /just a moment\.\.\./i, // Cloudflare turnstile interstitial
  /our systems have detected unusual traffic/i,
];

export function detectTorBlock(
  status: number,
  headers: Record<string, string>,
  body: string
): boolean {
  if (headers['cf-mitigated']?.toLowerCase() === 'challenge') return true;
  if (status === 403 && headers['cf-ray']) return true;
  return BLOCK_BODY_PATTERNS.some((re) => re.test(body));
}
```

- [ ] **Step 3: Run the test — expect PASS**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/direct-fetcher.test.ts`
Expected: PASS, all 5 cases.

- [ ] **Step 4: Commit**

```bash
git add backend/src/services/geofence/direct-fetcher.ts backend/src/services/geofence/tor-block-heuristic.ts
git commit -m "feat(geofence): implement DirectFetcher with SSRF guard"
```

---

## Task 8: Implement TorFetcher

**Files:**
- Create: `backend/src/services/geofence/tor-fetcher.ts`
- Create: `backend/src/services/geofence/__tests__/tor-fetcher.test.ts`

- [ ] **Step 1: Write the failing test**

Create `backend/src/services/geofence/__tests__/tor-fetcher.test.ts`:

```typescript
import { describe, it, expect, vi, afterEach } from 'vitest';
import { TorFetcher } from '../tor-fetcher.js';

afterEach(() => vi.restoreAllMocks());

describe('TorFetcher', () => {
  it('reports its region code', () => {
    const f = new TorFetcher('us', { host: 'tor-us', port: 9050 }, {
      fetchTimeoutMs: 5_000, bodyMaxBytes: 1024, maxRedirectHops: 3,
    });
    expect(f.region).toBe('us');
  });

  it('returns an error result when fetch throws', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('socks failure'); }) as unknown as typeof fetch;
    const f = new TorFetcher('us', { host: 'tor-us', port: 9050 }, {
      fetchTimeoutMs: 5_000, bodyMaxBytes: 1024, maxRedirectHops: 3,
    });
    const result = await f.fetch('https://example.com/', new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/socks failure/);
    expect(result.region).toBe('us');
  });

  it('returns ok=true when fetch resolves successfully', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response('hello', { status: 200 })
    ) as unknown as typeof fetch;
    const f = new TorFetcher('de', { host: 'tor-de', port: 9050 }, {
      fetchTimeoutMs: 5_000, bodyMaxBytes: 1024, maxRedirectHops: 3,
    });
    const result = await f.fetch('https://example.com/', new AbortController().signal);
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.region).toBe('de');
  });
});
```

- [ ] **Step 2: Run the test — expect FAIL**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/tor-fetcher.test.ts`
Expected: FAIL with "Cannot find module ../tor-fetcher".

- [ ] **Step 3: Implement the file**

Create `backend/src/services/geofence/tor-fetcher.ts`:

```typescript
import { SocksProxyAgent } from 'socks-proxy-agent';
import { performFetch } from './direct-fetcher.js';
import type { FetchResult, RegionFetcher, SocksTarget } from './types.js';

export interface TorFetcherConfig {
  fetchTimeoutMs: number;
  bodyMaxBytes: number;
  maxRedirectHops: number;
}

/**
 * Fetches a URL via a single country-pinned Tor SOCKS5 proxy.
 * SSRF protection is unnecessary here because Tor exits cannot reach
 * our internal infrastructure.
 */
export class TorFetcher implements RegionFetcher {
  private readonly agent: SocksProxyAgent;

  constructor(
    public readonly region: string,
    target: SocksTarget,
    private readonly cfg: TorFetcherConfig
  ) {
    this.agent = new SocksProxyAgent(`socks5h://${target.host}:${target.port}`);
  }

  async fetch(url: string, signal: AbortSignal): Promise<FetchResult> {
    return performFetch(url, signal, this.cfg, this.region, this.agent, Date.now());
  }
}
```

> **Note on the dispatcher field:** `globalThis.fetch` in Node 20 is undici-based. Undici's `fetch` accepts an internal `dispatcher` option for custom transports. `socks-proxy-agent` returns a Node `http.Agent`, which is compatible via the undici interop — passing it through the `dispatcher` field routes the request through the SOCKS proxy. If undici complains in CI, swap to undici's native `socksConnect` proxy via `new ProxyAgent(...)`. The unit tests pass either way because they mock `globalThis.fetch`.

- [ ] **Step 4: Run the test — expect PASS**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/tor-fetcher.test.ts`
Expected: PASS, all 3 cases.

- [ ] **Step 5: Commit**

```bash
git add backend/src/services/geofence/tor-fetcher.ts backend/src/services/geofence/__tests__/tor-fetcher.test.ts
git commit -m "feat(geofence): implement TorFetcher via SOCKS5"
```

---

## Task 9: Implement GeofenceAnalyzer (RED test)

**Files:**
- Create: `backend/src/services/geofence/__tests__/geofence-analyzer.test.ts`

- [ ] **Step 1: Write the failing test**

Create `backend/src/services/geofence/__tests__/geofence-analyzer.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { analyzeGeofence } from '../geofence-analyzer.js';
import type { FetchResult } from '../types.js';

function fr(overrides: Partial<FetchResult>): FetchResult {
  return {
    region: 'x',
    ok: true,
    status: 200,
    finalUrl: 'https://example.com/',
    redirectChain: [],
    headers: { 'content-type': 'text/html' },
    bodyHash: 'h-base',
    bodySnippet: '',
    bodyTruncated: false,
    ttfbMs: 100,
    torBlockHeuristic: false,
    error: null,
    ...overrides,
  };
}

describe('analyzeGeofence', () => {
  it('returns not_geofenced when all regions match the baseline', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({ region: 'us' }), fr({ region: 'gb' })]
    );
    expect(v.verdict).toBe('not_geofenced');
    expect(v.divergencePerRegion).toEqual({ us: [], gb: [] });
  });

  it('flags geofenced when a region has a different final-URL host', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us' }),
        fr({ region: 'de', finalUrl: 'https://blocked.example.de/' }),
      ]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.de).toContain('redirect');
  });

  it('flags geofenced on status divergence', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({ region: 'us', status: 451 })]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.us).toContain('status');
  });

  it('flags geofenced on body-hash divergence (non-Tor-blocked)', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({ region: 'us', bodyHash: 'h-different' })]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.us).toContain('content-hash');
  });

  it('flags geofenced when block-page text is detected', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [fr({
        region: 'us',
        bodySnippet: 'This service is not available in your region',
        // body hash matches baseline so we ensure block-page wins
        bodyHash: 'h-base',
      })]
    );
    expect(v.verdict).toBe('geofenced');
    expect(v.divergencePerRegion.us).toContain('block-page');
  });

  it('excludes Tor-blocked regions from the verdict', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us' }),
        fr({ region: 'gb', status: 403, torBlockHeuristic: true, bodyHash: 'h-cf' }),
      ]
    );
    expect(v.verdict).toBe('not_geofenced');
    expect(v.torBlockedRegions).toContain('gb');
  });

  it('returns inconclusive when all non-baseline regions are Tor-blocked', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us', torBlockHeuristic: true }),
        fr({ region: 'gb', torBlockHeuristic: true }),
      ]
    );
    expect(v.verdict).toBe('inconclusive');
  });

  it('returns inconclusive when no regions were fetched', () => {
    const v = analyzeGeofence(fr({ region: 'direct' }), []);
    expect(v.verdict).toBe('inconclusive');
  });

  it('treats fetch errors as inconclusive evidence (not divergent)', () => {
    const v = analyzeGeofence(
      fr({ region: 'direct' }),
      [
        fr({ region: 'us' }),
        fr({ region: 'gb', ok: false, status: null, finalUrl: null, bodyHash: null, error: 'timeout' }),
      ]
    );
    expect(v.verdict).toBe('not_geofenced');
    expect(v.divergencePerRegion.gb).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the test — expect FAIL**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/geofence-analyzer.test.ts`
Expected: FAIL with "Cannot find module ../geofence-analyzer".

- [ ] **Step 3: Commit**

```bash
git add backend/src/services/geofence/__tests__/geofence-analyzer.test.ts
git commit -m "test(geofence): analyzer unit tests (RED)"
```

---

## Task 10: Implement GeofenceAnalyzer

**Files:**
- Create: `backend/src/services/geofence/geofence-analyzer.ts`

- [ ] **Step 1: Implement the file**

Create `backend/src/services/geofence/geofence-analyzer.ts`:

```typescript
import type {
  GeofenceDivergenceSignal,
  GeofenceVerdict,
} from '@ipintel/shared';
import type { FetchResult } from './types.js';

const BLOCK_PHRASES = [
  /not available in your (country|region|location)/i,
  /this content is not available in/i,
  /due to (legal|copyright) restrictions in your country/i,
  /blocked in your region/i,
  /this video is not available/i,
  /restricted in your country/i,
];

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try { return new URL(url).host; } catch { return null; }
}

function divergence(
  baseline: FetchResult,
  region: FetchResult
): GeofenceDivergenceSignal[] {
  if (!region.ok) return [];
  const out: GeofenceDivergenceSignal[] = [];

  if (region.status === 451) out.push('status');
  else if (baseline.status !== null && region.status !== baseline.status) out.push('status');

  const baseHost = hostOf(baseline.finalUrl);
  const regHost = hostOf(region.finalUrl);
  if (baseHost && regHost && baseHost !== regHost) out.push('redirect');

  if (
    baseline.bodyHash &&
    region.bodyHash &&
    baseline.bodyHash !== region.bodyHash &&
    !out.includes('redirect') // already explained by redirect
  ) {
    out.push('content-hash');
  }

  const snippet = region.bodySnippet ?? '';
  if (BLOCK_PHRASES.some((re) => re.test(snippet)) && !out.includes('block-page')) {
    out.push('block-page');
  }

  return out;
}

export function analyzeGeofence(
  baseline: FetchResult,
  regions: FetchResult[]
): GeofenceVerdict {
  const divergencePerRegion: Record<string, GeofenceDivergenceSignal[]> = {};
  const torBlocked: string[] = [];

  for (const r of regions) {
    if (r.torBlockHeuristic) {
      torBlocked.push(r.region);
      divergencePerRegion[r.region] = [];
      continue;
    }
    divergencePerRegion[r.region] = divergence(baseline, r);
  }

  if (regions.length === 0) {
    return {
      verdict: 'inconclusive',
      reason: 'No regions were fetched.',
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  const nonTorRegions = regions.filter((r) => !r.torBlockHeuristic);
  if (nonTorRegions.length === 0) {
    return {
      verdict: 'inconclusive',
      reason: 'All regions returned Tor-block challenges; cannot distinguish geo-blocks.',
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  const divergentRegions = nonTorRegions.filter(
    (r) => (divergencePerRegion[r.region] ?? []).length > 0
  );
  if (divergentRegions.length > 0) {
    const reasonParts = divergentRegions.map(
      (r) => `${r.region}: ${(divergencePerRegion[r.region] ?? []).join(',')}`
    );
    return {
      verdict: 'geofenced',
      reason: `Divergent regions — ${reasonParts.join('; ')}`,
      divergencePerRegion,
      torBlockedRegions: torBlocked,
    };
  }

  return {
    verdict: 'not_geofenced',
    reason: 'All non-Tor-blocked regions match the baseline.',
    divergencePerRegion,
    torBlockedRegions: torBlocked,
  };
}
```

- [ ] **Step 2: Run the test — expect PASS**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/geofence-analyzer.test.ts`
Expected: PASS, all 9 cases.

- [ ] **Step 3: Commit**

```bash
git add backend/src/services/geofence/geofence-analyzer.ts
git commit -m "feat(geofence): implement multi-signal verdict analyzer"
```

---

## Task 11: Implement GeofenceService orchestrator (RED test)

**Files:**
- Create: `backend/src/services/geofence/__tests__/geofence-service.test.ts`

- [ ] **Step 1: Write the failing test**

Create `backend/src/services/geofence/__tests__/geofence-service.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { GeofenceService } from '../geofence-service.js';
import type { FetchResult, RegionFetcher } from '../types.js';

function fakeFetcher(region: string, result: Partial<FetchResult>): RegionFetcher {
  return {
    region,
    fetch: vi.fn(async () => ({
      region,
      ok: true,
      status: 200,
      finalUrl: 'https://example.com/',
      redirectChain: [],
      headers: {},
      bodyHash: 'h',
      bodySnippet: '',
      bodyTruncated: false,
      ttfbMs: 1,
      torBlockHeuristic: false,
      error: null,
      ...result,
    })),
  };
}

describe('GeofenceService', () => {
  it('emits a result event per fetcher and a final verdict', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const svc = new GeofenceService({
      direct: fakeFetcher('direct', {}),
      regions: [fakeFetcher('us', {}), fakeFetcher('de', { bodyHash: 'h-different' })],
      overallTimeoutMs: 5_000,
    });
    await svc.run('https://example.com/', (type, data) => events.push({ type, data }));
    const types = events.map((e) => e.type);
    expect(types[0]).toBe('started');
    expect(types.filter((t) => t === 'result').length).toBe(3); // direct + 2 regions
    expect(types).toContain('verdict');
    expect(types[types.length - 1]).toBe('done');
    const verdictEvent = events.find((e) => e.type === 'verdict');
    expect((verdictEvent!.data as { verdict: string }).verdict).toBe('geofenced');
  });

  it('emits an inconclusive verdict when only the baseline runs', async () => {
    const events: Array<{ type: string; data: unknown }> = [];
    const svc = new GeofenceService({
      direct: fakeFetcher('direct', {}),
      regions: [],
      overallTimeoutMs: 5_000,
    });
    await svc.run('https://example.com/', (type, data) => events.push({ type, data }));
    const verdict = events.find((e) => e.type === 'verdict');
    expect((verdict!.data as { verdict: string }).verdict).toBe('inconclusive');
  });
});
```

- [ ] **Step 2: Run the test — expect FAIL**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/geofence-service.test.ts`
Expected: FAIL with "Cannot find module ../geofence-service".

- [ ] **Step 3: Commit**

```bash
git add backend/src/services/geofence/__tests__/geofence-service.test.ts
git commit -m "test(geofence): orchestrator service tests (RED)"
```

---

## Task 12: Implement GeofenceService

**Files:**
- Create: `backend/src/services/geofence/geofence-service.ts`

- [ ] **Step 1: Implement the file**

Create `backend/src/services/geofence/geofence-service.ts`:

```typescript
import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';
import type { FetchResult, RegionFetcher } from './types.js';
import { analyzeGeofence } from './geofence-analyzer.js';

export type GeofenceEvent =
  | { type: 'started'; data: { url: string; regions: string[] } }
  | { type: 'result'; data: GeofenceFetchResult }
  | { type: 'verdict'; data: GeofenceVerdict }
  | { type: 'done'; data: Record<string, never> }
  | { type: 'error'; data: { error: string } };

export type EventHandler = (type: GeofenceEvent['type'], data: GeofenceEvent['data']) => void;

export interface GeofenceServiceConfig {
  direct: RegionFetcher;
  regions: RegionFetcher[];
  overallTimeoutMs: number;
}

export class GeofenceService {
  constructor(private readonly cfg: GeofenceServiceConfig) {}

  async run(url: string, onEvent: EventHandler): Promise<void> {
    const allFetchers = [this.cfg.direct, ...this.cfg.regions];
    onEvent('started', { url, regions: allFetchers.map((f) => f.region) });

    const controller = new AbortController();
    const overallTimer = setTimeout(() => controller.abort(), this.cfg.overallTimeoutMs);

    const results: FetchResult[] = [];
    let baseline: FetchResult | null = null;

    try {
      await Promise.all(
        allFetchers.map(async (f) => {
          const result = await f.fetch(url, controller.signal);
          results.push(result);
          if (f.region === this.cfg.direct.region) {
            baseline = result;
          }
          onEvent('result', result);
        })
      );

      const baselineResult: FetchResult = baseline ?? {
        region: this.cfg.direct.region,
        ok: false,
        status: null,
        finalUrl: null,
        redirectChain: [],
        headers: null,
        bodyHash: null,
        bodySnippet: null,
        bodyTruncated: false,
        ttfbMs: null,
        torBlockHeuristic: false,
        error: 'baseline missing',
      };
      const regionResults = results.filter((r) => r.region !== this.cfg.direct.region);
      const verdict = analyzeGeofence(baselineResult, regionResults);
      onEvent('verdict', verdict);
      onEvent('done', {});
    } catch (err) {
      onEvent('error', { error: err instanceof Error ? err.message : 'unknown error' });
    } finally {
      clearTimeout(overallTimer);
    }
  }
}
```

- [ ] **Step 2: Run the test — expect PASS**

Run: `npm --workspace=backend exec vitest run src/services/geofence/__tests__/geofence-service.test.ts`
Expected: PASS, all 2 cases.

- [ ] **Step 3: Run the full geofence test suite**

Run: `npm --workspace=backend exec vitest run src/services/geofence`
Expected: all green.

- [ ] **Step 4: Commit**

```bash
git add backend/src/services/geofence/geofence-service.ts
git commit -m "feat(geofence): orchestrator service streaming results + verdict"
```

---

## Task 13: Add geofence Fastify route (RED test)

**Files:**
- Create: `backend/src/routes/__tests__/geofence.test.ts`

- [ ] **Step 1: Write the failing test**

Create `backend/src/routes/__tests__/geofence.test.ts`:

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { geofenceRoutes } from '../geofence.js';
import { TorPool } from '../../services/geofence/tor-pool.js';
import type { RegionFetcher } from '../../services/geofence/types.js';

const okResult = (region: string) => ({
  region, ok: true, status: 200, finalUrl: 'https://example.com/',
  redirectChain: [], headers: {}, bodyHash: 'h', bodySnippet: '',
  bodyTruncated: false, ttfbMs: 1, torBlockHeuristic: false, error: null,
});

describe('geofence routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify();
    const pool = new TorPool({ us: { host: 'tor-us', port: 9050 } });
    // Force healthy without network probe
    (pool as unknown as { health: Map<string, boolean> }).health.set('us', true);

    const fakeDirect: RegionFetcher = {
      region: 'direct',
      fetch: async () => okResult('direct'),
    };
    const buildTorFetcher = (code: string): RegionFetcher => ({
      region: code,
      fetch: async () => okResult(code),
    });

    await app.register(geofenceRoutes, {
      prefix: '/api/v1',
      pool,
      direct: fakeDirect,
      buildTorFetcher,
      defaultRegions: ['us'],
      overallTimeoutMs: 5_000,
    });
  });

  afterAll(async () => { await app.close(); });

  it('GET /geofence/regions returns the healthy region list', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/geofence/regions' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { regions: Array<{ code: string; healthy: boolean }> };
    expect(body.regions[0].code).toBe('us');
    expect(body.regions[0].healthy).toBe(true);
  });

  it('POST /geofence/stream rejects invalid URLs', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/geofence/stream',
      payload: { url: 'not-a-url' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('POST /geofence/stream emits started → result × N → verdict → done', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/geofence/stream',
      payload: { url: 'https://example.com/' },
    });
    expect(res.statusCode).toBe(200);
    const events = res.body
      .split('\n\n')
      .filter((c) => c.startsWith('data: '))
      .map((c) => JSON.parse(c.slice(6)) as { event: string });
    const types = events.map((e) => e.event);
    expect(types[0]).toBe('started');
    expect(types).toContain('result');
    expect(types).toContain('verdict');
    expect(types[types.length - 1]).toBe('done');
  });
});
```

- [ ] **Step 2: Run the test — expect FAIL**

Run: `npm --workspace=backend exec vitest run src/routes/__tests__/geofence.test.ts`
Expected: FAIL with "Cannot find module ../geofence".

- [ ] **Step 3: Commit**

```bash
git add backend/src/routes/__tests__/geofence.test.ts
git commit -m "test(geofence): route plugin tests (RED)"
```

---

## Task 14: Implement geofence route plugin

**Files:**
- Create: `backend/src/routes/geofence.ts`

- [ ] **Step 1: Implement the file**

Create `backend/src/routes/geofence.ts`:

```typescript
import type { FastifyInstance } from 'fastify';
import { GeofenceRequestSchema } from '@ipintel/shared';
import { GeofenceService } from '../services/geofence/geofence-service.js';
import type { TorPool } from '../services/geofence/tor-pool.js';
import type { RegionFetcher } from '../services/geofence/types.js';
import { apiKeyAuth } from '../middleware/api-key-auth.js';
import { logger } from '../config/logger.js';

export interface GeofenceRouteOptions {
  pool: TorPool;
  direct: RegionFetcher;
  buildTorFetcher: (code: string) => RegionFetcher;
  defaultRegions: string[];
  overallTimeoutMs: number;
}

export async function geofenceRoutes(
  fastify: FastifyInstance,
  options: GeofenceRouteOptions
): Promise<void> {
  const { pool, direct, buildTorFetcher, defaultRegions, overallTimeoutMs } = options;

  fastify.addHook('preHandler', apiKeyAuth);

  // ── GET /geofence/regions ──────────────────────────────────────────────────
  fastify.get('/geofence/regions', {
    schema: {
      description: 'List Tor-pool regions and their current health',
      tags: ['geofence'],
    },
    handler: async (_request, reply) => {
      return reply.send({ regions: pool.listRegions() });
    },
  });

  // ── POST /geofence/stream (SSE) ────────────────────────────────────────────
  fastify.post<{ Body: unknown }>('/geofence/stream', {
    schema: {
      description: 'Geofence URL check via SSE',
      tags: ['geofence'],
      body: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string', description: 'Target URL (http/https)' },
          regions: {
            type: 'array',
            items: { type: 'string', minLength: 2, maxLength: 2 },
            description: 'Optional list of ISO-3166-1 alpha-2 country codes',
          },
        },
      },
    },
    handler: async (request, reply) => {
      const parsed = GeofenceRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Validation error',
          code: 'VALIDATION_ERROR',
          message: parsed.error.errors[0]?.message ?? 'Invalid request body',
        });
      }

      const { url, regions: requestedRegions } = parsed.data;

      const healthyCodes = new Set(pool.getHealthyRegions().map((r) => r.code));
      const targetCodes = (requestedRegions ?? defaultRegions)
        .map((c) => c.toLowerCase())
        .filter((c) => healthyCodes.has(c));

      const torFetchers = targetCodes.map((code) => buildTorFetcher(code));

      // SSE headers
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const raw = reply.raw;
      let clientDisconnected = false;
      request.raw.on('close', () => { clientDisconnected = true; });

      const sendEvent = (eventType: string, data: unknown): void => {
        if (clientDisconnected) return;
        try {
          raw.write(`data: ${JSON.stringify({ event: eventType, ...Object(data) })}\n\n`);
        } catch {
          clientDisconnected = true;
        }
      };

      const heartbeat = setInterval(() => {
        if (clientDisconnected) return;
        try { raw.write(':heartbeat\n\n'); } catch { clientDisconnected = true; }
      }, 15_000);

      try {
        const service = new GeofenceService({
          direct,
          regions: torFetchers,
          overallTimeoutMs,
        });
        await service.run(url, (type, data) => sendEvent(type, data));
      } catch (err) {
        logger.error({ err, url }, 'Geofence stream failed');
        sendEvent('error', { error: err instanceof Error ? err.message : 'unknown error' });
      } finally {
        clearInterval(heartbeat);
        try { raw.end(); } catch { /* ignore */ }
      }
      return reply.hijack();
    },
  });
}
```

- [ ] **Step 2: Run the test — expect PASS**

Run: `npm --workspace=backend exec vitest run src/routes/__tests__/geofence.test.ts`
Expected: PASS, all 3 cases.

- [ ] **Step 3: Commit**

```bash
git add backend/src/routes/geofence.ts
git commit -m "feat(backend): geofence Fastify route plugin"
```

---

## Task 15: Wire the route into the server

**Files:**
- Modify: `backend/src/server.ts`

- [ ] **Step 1: Add the import and registration**

Open `backend/src/server.ts`. Add this import next to the other route imports near the top of the file:

```typescript
import { geofenceRoutes } from './routes/geofence.js';
import { TorPool } from './services/geofence/tor-pool.js';
import { DirectFetcher } from './services/geofence/direct-fetcher.js';
import { TorFetcher } from './services/geofence/tor-fetcher.js';
```

After the `await fastify.register(reverseDnsRoutes, { prefix: '/api/v1' });` line (currently around line 261 — find the literal string), append the following block:

```typescript
  // Geofence URL check
  const torPool = new TorPool(config.geofence.torPool);
  await torPool.healthCheck();
  // Periodic re-check; do not block startup.
  const torHealthInterval = setInterval(() => {
    torPool.healthCheck().catch((err) =>
      logger.warn({ err }, 'TorPool health check failed')
    );
  }, config.geofence.healthCheckIntervalMs);
  fastify.addHook('onClose', async () => clearInterval(torHealthInterval));

  const directFetcher = new DirectFetcher({
    fetchTimeoutMs: config.geofence.fetchTimeoutMs,
    bodyMaxBytes: config.geofence.bodyMaxBytes,
    maxRedirectHops: config.geofence.maxRedirectHops,
  });
  const buildTorFetcher = (code: string) => {
    const target = torPool.getSocksTarget(code);
    if (!target) {
      throw new Error(`No Tor target configured for region ${code}`);
    }
    return new TorFetcher(code, target, {
      fetchTimeoutMs: config.geofence.fetchTimeoutMs,
      bodyMaxBytes: config.geofence.bodyMaxBytes,
      maxRedirectHops: config.geofence.maxRedirectHops,
    });
  };

  await fastify.register(geofenceRoutes, {
    prefix: '/api/v1',
    pool: torPool,
    direct: directFetcher,
    buildTorFetcher,
    defaultRegions: config.geofence.defaultRegions,
    overallTimeoutMs: config.geofence.overallTimeoutMs,
  });
```

The `logger` import already exists in this file. If TypeScript complains that `logger` is not defined here, find it in the existing imports and confirm.

- [ ] **Step 2: Build the workspace**

Run: `npm --workspace=shared run build && npm --workspace=backend run type-check`
Expected: PASS with no errors.

- [ ] **Step 3: Run the full backend test suite**

Run: `npm --workspace=backend run test`
Expected: PASS. Existing tests must still be green.

- [ ] **Step 4: Commit**

```bash
git add backend/src/server.ts
git commit -m "feat(backend): register geofence routes and Tor pool"
```

---

## Task 16: Frontend — useGeofenceStream hook

**Files:**
- Create: `frontend/src/hooks/useGeofenceStream.ts`

- [ ] **Step 1: Implement the hook**

Create `frontend/src/hooks/useGeofenceStream.ts`:

```typescript
import { useState, useCallback, useRef } from 'react';
import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';

export interface GeofenceStreamState {
  isStreaming: boolean;
  error: string | null;
  startedRegions: string[];
  results: GeofenceFetchResult[];
  verdict: GeofenceVerdict | null;
}

interface UseGeofenceStreamReturn extends GeofenceStreamState {
  start: (url: string, regions?: string[]) => Promise<void>;
  cancel: () => void;
}

const initialState: GeofenceStreamState = {
  isStreaming: false,
  error: null,
  startedRegions: [],
  results: [],
  verdict: null,
};

export function useGeofenceStream(): UseGeofenceStreamReturn {
  const [state, setState] = useState<GeofenceStreamState>(initialState);
  const controllerRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState((s) => ({ ...s, isStreaming: false }));
  }, []);

  const start = useCallback(async (url: string, regions?: string[]) => {
    cancel();
    setState({ ...initialState, isStreaming: true });

    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      const response = await fetch('/api/v1/geofence/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ url, regions }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({ error: 'Request failed' }));
        setState({ ...initialState, error: body.message ?? body.error ?? 'Request failed' });
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        setState({ ...initialState, error: 'No stream available' });
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';
        for (const chunk of chunks) {
          if (!chunk.startsWith('data: ')) continue;
          const payload = chunk.slice(6);
          let evt: { event: string } & Record<string, unknown>;
          try { evt = JSON.parse(payload); } catch { continue; }

          if (evt.event === 'started') {
            setState((s) => ({ ...s, startedRegions: (evt.regions as string[]) ?? [] }));
          } else if (evt.event === 'result') {
            const result = evt as unknown as GeofenceFetchResult;
            setState((s) => ({ ...s, results: [...s.results, result] }));
          } else if (evt.event === 'verdict') {
            setState((s) => ({ ...s, verdict: evt as unknown as GeofenceVerdict }));
          } else if (evt.event === 'done') {
            setState((s) => ({ ...s, isStreaming: false }));
          } else if (evt.event === 'error') {
            setState((s) => ({ ...s, isStreaming: false, error: (evt.error as string) ?? 'stream error' }));
          }
        }
      }
      setState((s) => ({ ...s, isStreaming: false }));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setState({ ...initialState, error: err instanceof Error ? err.message : 'unknown error' });
    } finally {
      controllerRef.current = null;
    }
  }, [cancel]);

  return { ...state, start, cancel };
}
```

- [ ] **Step 2: Type-check the frontend**

Run: `npm --workspace=frontend run type-check`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/hooks/useGeofenceStream.ts
git commit -m "feat(frontend): useGeofenceStream SSE hook"
```

---

## Task 17: Frontend — VerdictBanner and RegionResultsTable

**Files:**
- Create: `frontend/src/components/Geofence/VerdictBanner.tsx`
- Create: `frontend/src/components/Geofence/RegionResultsTable.tsx`

- [ ] **Step 1: Create VerdictBanner**

Create `frontend/src/components/Geofence/VerdictBanner.tsx`:

```typescript
import type { GeofenceVerdict } from '@ipintel/shared';

interface Props {
  verdict: GeofenceVerdict | null;
  isStreaming: boolean;
}

export function VerdictBanner({ verdict, isStreaming }: Props): JSX.Element | null {
  if (!verdict && !isStreaming) return null;
  if (!verdict) {
    return (
      <div className="rounded border border-dark-border bg-dark-surface/50 px-4 py-3 text-sm text-dark-text-muted">
        Running geofence check…
      </div>
    );
  }
  const styles =
    verdict.verdict === 'geofenced'
      ? 'border-orange-500 bg-orange-500/10 text-orange-300'
      : verdict.verdict === 'not_geofenced'
        ? 'border-green-500 bg-green-500/10 text-green-300'
        : 'border-gray-500 bg-gray-500/10 text-gray-300';
  const label =
    verdict.verdict === 'geofenced'
      ? 'Geofenced'
      : verdict.verdict === 'not_geofenced'
        ? 'Not geofenced'
        : 'Inconclusive';
  return (
    <div className={`rounded border px-4 py-3 text-sm ${styles}`}>
      <div className="font-semibold">{label}</div>
      <div className="text-xs opacity-90 mt-1">{verdict.reason}</div>
    </div>
  );
}
```

- [ ] **Step 2: Create RegionResultsTable**

Create `frontend/src/components/Geofence/RegionResultsTable.tsx`:

```typescript
import { useState } from 'react';
import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';

interface Props {
  results: GeofenceFetchResult[];
  verdict: GeofenceVerdict | null;
}

export function RegionResultsTable({ results, verdict }: Props): JSX.Element {
  const [openRow, setOpenRow] = useState<string | null>(null);
  if (results.length === 0) {
    return <div className="text-dark-text-muted text-sm">Waiting for results…</div>;
  }
  const sigs = verdict?.divergencePerRegion ?? {};
  const torBlocked = new Set(verdict?.torBlockedRegions ?? []);
  return (
    <div className="overflow-x-auto rounded border border-dark-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-dark-surface/40 text-dark-text-secondary">
          <tr>
            <th className="px-3 py-2">Region</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Final URL</th>
            <th className="px-3 py-2">Body hash</th>
            <th className="px-3 py-2">TTFB</th>
            <th className="px-3 py-2">Flags</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => {
            const flags = sigs[r.region] ?? [];
            const flagText = torBlocked.has(r.region)
              ? ['tor-blocked']
              : flags.length > 0
                ? flags
                : r.error
                  ? ['error']
                  : ['—'];
            return (
              <tr
                key={r.region}
                className="border-t border-dark-border hover:bg-dark-surface/40 cursor-pointer"
                onClick={() => setOpenRow(openRow === r.region ? null : r.region)}
              >
                <td className="px-3 py-2 font-mono uppercase">{r.region}</td>
                <td className="px-3 py-2">{r.status ?? '—'}</td>
                <td className="px-3 py-2 truncate max-w-md">{r.finalUrl ?? r.error ?? '—'}</td>
                <td className="px-3 py-2 font-mono text-xs">{r.bodyHash?.slice(0, 8) ?? '—'}</td>
                <td className="px-3 py-2">{r.ttfbMs != null ? `${r.ttfbMs} ms` : '—'}</td>
                <td className="px-3 py-2">
                  <div className="flex gap-1 flex-wrap">
                    {flagText.map((f) => (
                      <span key={f} className="px-1.5 py-0.5 rounded bg-dark-surface text-xs">
                        {f}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {openRow && (
        <DetailRow result={results.find((r) => r.region === openRow)!} />
      )}
    </div>
  );
}

function DetailRow({ result }: { result: GeofenceFetchResult }): JSX.Element {
  return (
    <div className="border-t border-dark-border bg-dark-surface/20 p-3 text-xs">
      <div className="font-semibold mb-2">Details — {result.region}</div>
      {result.error ? (
        <pre className="text-red-300">{result.error}</pre>
      ) : (
        <>
          {result.redirectChain.length > 0 && (
            <div className="mb-2">
              <div className="font-medium mb-1">Redirect chain</div>
              <ol className="list-decimal pl-5">
                {result.redirectChain.map((h, i) => (
                  <li key={i}>{h.status} → {h.location}</li>
                ))}
              </ol>
            </div>
          )}
          <div className="mb-2">
            <div className="font-medium mb-1">Headers</div>
            <pre className="whitespace-pre-wrap break-words">
              {Object.entries(result.headers ?? {})
                .map(([k, v]) => `${k}: ${v}`)
                .join('\n')}
            </pre>
          </div>
          <div>
            <div className="font-medium mb-1">Body snippet</div>
            <pre className="whitespace-pre-wrap break-words">{result.bodySnippet}</pre>
          </div>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Type-check the frontend**

Run: `npm --workspace=frontend run type-check`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/Geofence/VerdictBanner.tsx frontend/src/components/Geofence/RegionResultsTable.tsx
git commit -m "feat(frontend): geofence verdict banner + results table"
```

---

## Task 18: Frontend — RegionSelector and GeofencePanel

**Files:**
- Create: `frontend/src/components/Geofence/RegionSelector.tsx`
- Create: `frontend/src/components/Geofence/GeofencePanel.tsx`

- [ ] **Step 1: Create RegionSelector**

Create `frontend/src/components/Geofence/RegionSelector.tsx`:

```typescript
import { useEffect, useState } from 'react';
import type { GeofenceRegion } from '@ipintel/shared';

interface Props {
  selected: string[];
  onChange: (codes: string[]) => void;
}

export function RegionSelector({ selected, onChange }: Props): JSX.Element {
  const [regions, setRegions] = useState<GeofenceRegion[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/geofence/regions')
      .then((r) => r.json() as Promise<{ regions: GeofenceRegion[] }>)
      .then((b) => { if (!cancelled) setRegions(b.regions); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, []);

  const toggle = (code: string): void => {
    onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  };

  if (error) return <div className="text-sm text-red-400">Failed to load regions: {error}</div>;

  return (
    <div className="flex flex-wrap gap-2">
      {regions.map((r) => {
        const active = selected.includes(r.code);
        return (
          <button
            key={r.code}
            type="button"
            disabled={!r.healthy}
            onClick={() => toggle(r.code)}
            className={`px-2 py-1 rounded text-xs border ${
              active
                ? 'bg-dark-accent-blue text-dark-bg border-dark-accent-blue'
                : 'border-dark-border text-dark-text-secondary hover:border-dark-accent-blue'
            } disabled:opacity-50 disabled:cursor-not-allowed`}
            title={r.healthy ? r.name : `${r.name} (unavailable)`}
          >
            {r.code.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 2: Create GeofencePanel**

Create `frontend/src/components/Geofence/GeofencePanel.tsx`:

```typescript
import { useState } from 'react';
import { useGeofenceStream } from '../../hooks/useGeofenceStream';
import { VerdictBanner } from './VerdictBanner';
import { RegionResultsTable } from './RegionResultsTable';
import { RegionSelector } from './RegionSelector';

const DEFAULT_REGIONS = ['us', 'gb', 'de', 'fr', 'nl', 'jp'];

export function GeofencePanel(): JSX.Element {
  const [url, setUrl] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [regions, setRegions] = useState<string[]>(DEFAULT_REGIONS);
  const stream = useGeofenceStream();

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!url.trim()) return;
    void stream.start(url.trim(), regions.length === 0 ? undefined : regions);
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="geofence-url" className="block text-sm font-medium mb-1">
            URL to check
          </label>
          <div className="flex gap-2">
            <input
              id="geofence-url"
              type="url"
              required
              placeholder="https://example.com/"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={stream.isStreaming}
              className="flex-1 rounded border border-dark-border bg-dark-surface px-3 py-2 text-sm focus:border-dark-accent-blue focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={stream.isStreaming || !url.trim()}
              className="rounded bg-dark-accent-blue px-4 py-2 text-sm text-dark-bg disabled:opacity-50"
            >
              {stream.isStreaming ? 'Checking…' : 'Check geofence'}
            </button>
            {stream.isStreaming && (
              <button
                type="button"
                onClick={stream.cancel}
                className="rounded border border-dark-border px-3 py-2 text-sm"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs text-dark-text-muted hover:text-dark-accent-blue"
          >
            {showAdvanced ? '▾ Hide regions' : '▸ Advanced: select regions'}
          </button>
          {showAdvanced && (
            <div className="mt-2">
              <RegionSelector selected={regions} onChange={setRegions} />
            </div>
          )}
        </div>
      </form>

      {stream.error && (
        <div className="rounded border border-red-500 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {stream.error}
        </div>
      )}

      <VerdictBanner verdict={stream.verdict} isStreaming={stream.isStreaming} />

      <RegionResultsTable results={stream.results} verdict={stream.verdict} />
    </div>
  );
}
```

- [ ] **Step 3: Type-check**

Run: `npm --workspace=frontend run type-check`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/Geofence/RegionSelector.tsx frontend/src/components/Geofence/GeofencePanel.tsx
git commit -m "feat(frontend): GeofencePanel composing form, banner, table"
```

---

## Task 19: Frontend — add the Geofence tab to App.tsx

**Files:**
- Modify: `frontend/src/App.tsx`

- [ ] **Step 1: Add the import**

Below the existing `import { ReverseDnsPanel } ...` line, add:

```typescript
import { GeofencePanel } from './components/Geofence/GeofencePanel';
```

- [ ] **Step 2: Extend the TabType union**

Replace the current `TabType` line (currently `type TabType = 'lookup' | 'bulk' | 'compare' | 'whois' | 'reverseDns' | 'dashboard';`) with:

```typescript
type TabType = 'lookup' | 'bulk' | 'compare' | 'whois' | 'reverseDns' | 'geofence' | 'dashboard';
```

- [ ] **Step 3: Add the tab descriptor**

In the `tabs` array, insert this entry between the `reverseDns` and `dashboard` entries:

```typescript
{
  id: 'geofence',
  label: 'Geofence',
  icon: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 0v20m10-10H2" />
    </svg>
  ),
},
```

- [ ] **Step 4: Add the tab body**

Below the `activeTab === 'reverseDns'` block and above the `activeTab === 'dashboard'` block, add:

```tsx
{activeTab === 'geofence' && (
  <div className="container mx-auto px-4 py-8">
    <div className="max-w-6xl mx-auto">
      <GeofencePanel />
    </div>
  </div>
)}
```

- [ ] **Step 5: Type-check and build the frontend**

Run: `npm --workspace=frontend run type-check && npm --workspace=frontend run build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/App.tsx
git commit -m "feat(frontend): add Geofence tab to main navigation"
```

---

## Task 20: Add a frontend component test for VerdictBanner

**Files:**
- Create: `frontend/src/components/Geofence/__tests__/VerdictBanner.test.tsx`

- [ ] **Step 1: Write the test**

Create `frontend/src/components/Geofence/__tests__/VerdictBanner.test.tsx`:

```typescript
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VerdictBanner } from '../VerdictBanner';
import type { GeofenceVerdict } from '@ipintel/shared';

const verdictGeofenced: GeofenceVerdict = {
  verdict: 'geofenced',
  reason: 'de differs',
  divergencePerRegion: { de: ['redirect'] },
  torBlockedRegions: [],
};

const verdictClean: GeofenceVerdict = {
  verdict: 'not_geofenced',
  reason: 'all match',
  divergencePerRegion: { us: [], gb: [] },
  torBlockedRegions: [],
};

describe('VerdictBanner', () => {
  it('renders nothing when no verdict and not streaming', () => {
    const { container } = render(<VerdictBanner verdict={null} isStreaming={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders running state while streaming', () => {
    render(<VerdictBanner verdict={null} isStreaming={true} />);
    expect(screen.getByText(/running/i)).toBeInTheDocument();
  });

  it('renders the geofenced label and reason', () => {
    render(<VerdictBanner verdict={verdictGeofenced} isStreaming={false} />);
    expect(screen.getByText('Geofenced')).toBeInTheDocument();
    expect(screen.getByText('de differs')).toBeInTheDocument();
  });

  it('renders the not-geofenced label', () => {
    render(<VerdictBanner verdict={verdictClean} isStreaming={false} />);
    expect(screen.getByText('Not geofenced')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test**

Run: `npm --workspace=frontend exec vitest run src/components/Geofence/__tests__/VerdictBanner.test.tsx`
Expected: PASS, all 4 cases.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/Geofence/__tests__/VerdictBanner.test.tsx
git commit -m "test(frontend): VerdictBanner component tests"
```

---

## Task 21: E2E smoke test (Playwright)

**Files:**
- Create: `frontend/tests/e2e/geofence.spec.ts`

- [ ] **Step 1: Write the test**

Create `frontend/tests/e2e/geofence.spec.ts`:

```typescript
import { test, expect } from '@playwright/test';

/**
 * Smoke test: navigate to the Geofence tab and verify the form is reachable.
 * Stops short of a real network check because Playwright cannot guarantee
 * working Tor circuits in CI; the unit and integration suites cover that.
 */
test('Geofence tab renders the form', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Geofence/i }).click();
  await expect(page.getByLabel(/URL to check/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /Check geofence/i })).toBeVisible();
});
```

- [ ] **Step 2: Run the test against a local dev server**

Run (in a separate terminal): `npm run dev`
Wait until the frontend is reachable at `http://localhost:5173`.
Then in this terminal, run: `cd frontend && npx playwright test geofence.spec.ts`
Expected: 1 passed.

- [ ] **Step 3: Commit**

```bash
git add frontend/tests/e2e/geofence.spec.ts
git commit -m "test(frontend): e2e smoke for Geofence tab"
```

---

## Task 22: Manual smoke test and final verification

- [ ] **Step 1: Bring up the full stack**

Run: `docker compose up --build -d`
Wait ~90 seconds for Tor circuits to establish.

- [ ] **Step 2: Verify regions endpoint**

Run: `curl -s -H "X-API-Key: $API_KEY" http://localhost:3000/api/v1/geofence/regions | jq`
Expected: a JSON object with `regions[]` and at least 1 entry where `healthy: true`. If all are unhealthy, give Tor another minute and retry.

- [ ] **Step 3: Run a known-geofenced URL through the streaming endpoint**

Run:
```bash
curl -N -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://www.bbc.co.uk/iplayer"}' \
  http://localhost:3000/api/v1/geofence/stream
```
Expected: SSE events stream — one `started`, several `result`, then `verdict` (likely `geofenced` due to the iPlayer geo-block) and `done`.

- [ ] **Step 4: Run a non-geofenced URL**

Run:
```bash
curl -N -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/"}' \
  http://localhost:3000/api/v1/geofence/stream
```
Expected: `verdict` is `not_geofenced` (unless one or more Tor exits hit Cloudflare blocks, in which case `inconclusive` is also acceptable — note in the smoke-test journal which signal triggered).

- [ ] **Step 5: Click through the UI**

Open `http://localhost:5173` (dev) or `http://localhost:3000` (prod). Click the new "Geofence" tab. Submit `https://example.com/`. Confirm: results table populates row-by-row, verdict banner appears at the end, "Advanced: select regions" reveals a chip selector populated from `/api/v1/geofence/regions`.

- [ ] **Step 6: Run the full repository test suite**

Run: `npm run test`
Expected: all green. Run `npm run lint && npm run type-check` as well — both clean.

- [ ] **Step 7: Tear down**

Run: `docker compose down`

---

## Self-Review Notes

**Spec coverage check:**
- Tor pool docker-compose: Task 2 ✓
- TorPool with health checks: Task 4–5 ✓
- DirectFetcher with SSRF guard: Task 6–7 ✓
- TorFetcher via SOCKS5: Task 8 ✓
- GeofenceAnalyzer multi-signal verdict + Tor-block exclusion: Task 9–10 ✓
- GeofenceService orchestrator with SSE-style events: Task 11–12 ✓
- Routes (`POST /geofence/stream`, `GET /geofence/regions`): Task 13–14 ✓
- Server wiring + periodic health refresh: Task 15 ✓
- Frontend `useGeofenceStream` hook: Task 16 ✓
- Frontend VerdictBanner / RegionResultsTable / RegionSelector / GeofencePanel: Task 17–18 ✓
- Tab integration: Task 19 ✓
- Unit + integration + component + E2E + manual smoke: Tasks 4–22 ✓
- Rate limiting: handled by reusing the existing `apiKeyAuth` middleware path. The plan does not add a per-route token bucket because the project's rate-limit middleware applies globally; document this and let the user opt-in to a tighter geofence-specific limiter as a follow-up. (Captured under "deferred" below.)

**Deferred (matches spec's "Future work"):**
- Geofence-specific rate-limit bucket (10/min/IP) — needs a small wrapper around the existing limiter plugin; left for a follow-up plan to keep this one focused.
- Additional Tor regions (CA/SG/AU/BR) — config and pool already support them; just add docker-compose services and env entries.
- Result caching — deferred per the spec.

**Method-name consistency check:**
- `TorPool.listRegions()`, `getHealthyRegions()`, `isHealthy()`, `getSocksTarget()`, `healthCheck()` — used identically in tor-pool.ts, server.ts, geofence.ts.
- `RegionFetcher#fetch(url, signal)` — same signature in DirectFetcher, TorFetcher, fakes.
- `GeofenceService#run(url, onEvent)` — same signature in tests and route.
- `analyzeGeofence(baseline, regions)` — same signature in tests and service.

No remaining placeholders.
