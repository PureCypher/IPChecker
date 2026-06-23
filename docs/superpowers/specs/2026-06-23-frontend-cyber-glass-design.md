# Track B — Frontend "Elevated Cyber-Glass" Design Spec

- **Date:** 2026-06-23
- **Status:** Approved (direction + signature + type) → ready for TB-0 plan
- **Program:** Platform redesign, Track B of 2. Built on Track A's frozen §4 data contract (C1–C5).
- **Direction (user-chosen):** Elevated Cyber-Glass — keep the neon green/cyan threat-intel identity, add glassmorphism depth, glow, and deliberate motion. Distinctive *within* that lane, not the generic near-black + single-acid-accent default.

---

## 1. Subject & thesis

The product is a **SOC analyst's console**: 26 threat feeds reaching trust-weighted *consensus* on an IP, live. The hero is that consensus moment. Audience: security analysts, pentesters, infra engineers. The page's single job: enter an IP → get a fast, honest verdict + rich correlated intel + AI assessment.

## 2. Design tokens

### Color (CSS custom properties, space-separated RGB for Tailwind alpha)
```
--void:        7 7 11      /* #07070b — canvas; deeper than today so glass reads */
--glass-rgb:   18 22 34    /* frosted panel base; used at ~0.55 alpha + backdrop-blur */
--border:      40 46 64    /* hairline glass edge */
--signal:      0 255 136   /* #00ff88 — clean / primary (UNCHANGED identity) */
--scan:        0 212 255   /* #00d4ff — data / scanning / links (UNCHANGED) */
--alert:       255 59 92   /* #ff3b5c — malicious (refined from #ff4444) */
--amber:       255 182 72  /* #ffb648 — suspicious / stale / timeout */
--text:        232 237 244 /* #e8edf4 */
--text-muted:  138 147 166 /* #8a93a6 */
```
- Glass surface: `background: rgb(var(--glass-rgb) / 0.55); backdrop-filter: blur(20px) saturate(140%); border: 1px solid rgb(var(--signal) / 0.12);`
- Verdict glow color is data-driven: clean→`--signal`, suspicious→`--amber`, malicious→`--alert`.
- Retain the existing animated grid + radial glow background, but recede it (lower opacity) so glass panels float above it.

### Type
- **Display — Chakra Petch** (600/700): verdict word, section headers, the big IP. Squared cyber-industrial; used with restraint.
- **Data — JetBrains Mono** (400/500/600): IP addresses, ASN/org, provider rows, metrics, badges. Monospace is correct for addresses.
- **Body — Inter** (400/500/600): prose, descriptions, help text.
- Load via Google Fonts (Inter + JetBrains Mono already loaded; add Chakra Petch).
- Scale (rem): display 2.5 / 2 / 1.5; body 0.95 base / 0.85 small; mono data 0.9 / 0.8 caption. Letter-spacing: display `-0.01em`, mono labels `0.06em` uppercase.

### Radius / depth / motion
- Radius: panels `16px`, chips/pills `999px`, inputs `12px`.
- Elevation = blur + a faint inner signal ring, not heavy drop shadows: `box-shadow: 0 8px 40px rgb(0 0 0 / 0.4), inset 0 0 0 1px rgb(var(--signal)/0.08)`.
- Motion durations: micro 150ms, panel-in 400ms (slide-up + fade), consensus fill scales with stream timing. Easing `cubic-bezier(.2,.8,.2,1)`. **All motion gated behind `prefers-reduced-motion`.**

## 3. Signature — the Live Consensus Core

The one bold element. A glass verdict card whose center is a **verdict orb**:
- **During a lookup** (driven by the real SSE `provider_complete` events from `useStreamingLookup`): a ring of 26 provider nodes encircles the orb; each node **ignites** (scan-cyan pulse) as its `provider_complete` arrives; a **consensus ring** fills (`completed/total`). When `lookup_complete` lands, the orb resolves its glow to the verdict color and the verdict word (CLEAN / SUSPICIOUS / MALICIOUS) snaps in (Chakra Petch).
- **At rest:** a slow conic **radar sweep** rotates behind the frosted orb (~8s), signalling "live monitoring."
- **Reduced motion:** no sweep, no ignition; nodes render in final state, verdict appears statically.
- Implemented as an isolated `<ConsensusCore>` component (CSS conic-gradient + transforms preferred for crispness + reduced-motion ease). Consumes `{ completedProviders, progress, total, verdict, isStreaming }`.

This embodies the subject (consensus assembling) and is what users will remember. Everything around it stays quiet glass.

## 4. Component treatment catalog (TB-0 primitives)

- **GlassPanel** — the frosted surface; props for accent tint (signal/scan/amber/alert) and an optional ambient.
- **PillNav** — the tab bar becomes a single floating glass pill rail; active tab gets a signal underglow + the icon tints scan-cyan. Keyboard-navigable (roving tabindex), `aria-current`.
- **FlagChip** — replaces the emoji `✅/❌`. A glass chip with a hexagon glyph + label; on = tinted/ringed in the flag's color, off = muted outline. Flags: VPN, Proxy, Tor, Hosting, Mobile.
- **StatusBadge** — mono uppercase pill with a leading dot: `live` (signal), `cache` (scan), `stale · refreshing` (amber, pulsing), `db` (muted), risk levels.
- **ProviderRow** — a glass row: provider name (mono), latency, and a status glyph: ✓ success (signal), ⏱ **timedOut** (amber — contract C3), ✕ failed (alert), all distinct.
- **VerdictCard** — wraps ConsensusCore + the headline IP + the one-line summary (geo · org · flag count).
- **MetricTile** — small glass tile for a single number (abuse score, providers reporting) with a scan-cyan label.

## 5. Contract-driven states (the reason the backend went first)

| Contract | UI state |
|---|---|
| **C1** async LLM | AIAnalysis panel shows an "Analyzing threat intelligence…" shimmer skeleton, then hydrates when the `llm_analysis` SSE event arrives (or on a later enriched cache hit). Never blocks the verdict. |
| **C2** `source:'stale'` | `stale · refreshing` amber StatusBadge on the verdict card; a subtle re-scan shimmer; resolves when the background refresh lands. |
| **C3** per-provider `timedOut` | ProviderRow renders a distinct amber ⏱ timeout glyph, separate from red ✕ failures. |
| **C4** providers failed | A muted line under the verdict: "N of 26 providers unavailable — verdict from M sources." So a clean verdict on partial data is honest. |

## 6. Per-screen direction (built across TB-1…TB-3)

- **Lookup (hero):** VerdictCard (ConsensusCore) → GEO+map / THREAT / FLAGS glass panels → AI panel. The map (Leaflet) re-themed: void basemap, signal/scan markers, glass popups.
- **Bulk:** glass table; rows stream status; per-row mini verdict dot; click → opens Lookup.
- **Compare:** two/three VerdictCards side by side; diffs highlighted in scan-cyan.
- **WHOIS / Reverse DNS / Geofence:** glass panels + the same chip/badge/row primitives; geofence regions as glass tiles with consensus-style verdict.
- **Dashboard:** glass stat tiles + recharts re-themed to the palette (signal/scan series on void, no gridline clutter).

## 7. Quality floor (non-negotiable, built in from TB-0)

- Responsive to mobile (the VerdictCard stacks; nav pill becomes scrollable).
- Visible keyboard focus (signal outline) on every interactive element; `prefers-reduced-motion` fully respected (no sweep/ignition/parallax).
- Color is never the only signal (icons + text accompany verdict/flag colors) — colorblind-safe.
- Dark-mode-only (unchanged); contrast ≥ 4.5:1 for text on glass (verified against the void canvas).
- Refactor oversized components while restyling: `AIAnalysis` (560 lines), `Dashboard` (539), `ComparisonView` (518) split into focused subcomponents (≤300 lines).

## 8. Track B phasing (each → its own implementation plan, subagent-driven build + visual critique)

- **TB-0 — Design foundation:** tokens + glass utilities (CSS/Tailwind), the 3 fonts, and the primitive components (GlassPanel, PillNav, FlagChip, StatusBadge, ProviderRow, MetricTile, **ConsensusCore**). A primitives showcase route for visual review. Everything builds on this.
- **TB-1 — Core lookup flow:** Header, PillNav wiring, SearchSection, VerdictCard + live ConsensusCore + LookupProgress, ResultsSection (glass panels; FlagChips replace emoji).
- **TB-2 — AI + contract states:** AIAnalysis async panel (split + restyle) + the C1–C4 states wired to the real hooks.
- **TB-3 — Remaining tabs:** Bulk, Compare, WHOIS, Reverse DNS, Geofence, Dashboard restyled + chart/map theming.
- **TB-4 — Motion orchestration, a11y audit, responsive pass, reduced-motion verification.**

**Execution note:** visual work is verified by *building + screenshot critique* (run the frontend, inspect, iterate) rather than pure red-green TDD — components still ship with a render/a11y test, but the primary gate is visual + accessibility review.

---

## Self-review notes

- **Not the default:** the brief chose the dark+neon lane; the differentiators (glass depth, the Consensus-Core signature tied to real SSE events, Chakra Petch display, honest contract-driven states) make it specific to *this* threat-intel product, not a generic acid-on-black page.
- **One bold thing:** the ConsensusCore is the single risk; all other surfaces are quiet glass (Chanel's "remove one accessory" — no competing animations).
- **Grounded in real content:** every signature beat maps to actual data (SSE provider events, trust-weighted verdict, timedOut/stale/partial states from the frozen contract).
