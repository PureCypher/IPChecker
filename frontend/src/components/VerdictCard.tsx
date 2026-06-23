import type { CorrelatedIpRecord } from '@ipintel/shared';
import { GlassPanel } from './glass/GlassPanel.js';
import { ConsensusCore } from './glass/ConsensusCore.js';
import type { Verdict } from './glass/ConsensusCore.js';
import { StatusBadge } from './glass/StatusBadge.js';
import type { StatusVariant } from './glass/StatusBadge.js';

export interface VerdictCardProps {
  /** Final correlated record once available; null while still resolving. */
  result: CorrelatedIpRecord | null;
  /** Streaming-state fields, passed straight through to drive the live ConsensusCore. */
  progress: number;
  total: number;
  completedProviders: Array<{ name: string; success: boolean }>;
  isStreaming: boolean;
  /** From useStreamingLookup — selects the source StatusBadge variant. */
  fromCache: boolean;
  className?: string;
}

/**
 * Derive the consensus verdict from the correlated record (spec §5/§6).
 * riskLevel + anonymizing-network flags are the source of truth — NOT
 * metadata.llmAnalysis.verdict.
 */
function deriveVerdict(result: CorrelatedIpRecord | null): Verdict | null {
  if (!result) return null;
  const risk = result.threat?.riskLevel;
  const f = result.flags ?? {};
  const anonymizing = !!(f.isTor || f.isVpn || f.isProxy);

  if (risk === 'high') return 'malicious';
  if (risk === 'medium') return 'suspicious';
  if (anonymizing) return 'suspicious';
  return 'clean';
}

/** Map the record source (+ fromCache hint) to a StatusBadge variant. */
function resolveSourceVariant(
  source: CorrelatedIpRecord['metadata']['source'] | undefined,
  fromCache: boolean
): StatusVariant | null {
  if (source === 'cache') return 'cache';
  if (source === 'stale') return 'stale';
  if (source === 'db') return 'db';
  if (source === 'live') return fromCache ? 'cache' : 'live';
  // Source missing but cache hint present.
  if (fromCache) return 'cache';
  return null;
}

/** One-line summary, preferring the LLM summary then a flags/threat-derived sentence. */
function buildSummary(result: CorrelatedIpRecord, providerCount: number): string {
  const llmSummary = result.metadata?.llmAnalysis?.summary;
  if (llmSummary) return llmSummary;

  const f = result.flags ?? {};
  const signals: string[] = [];
  if (f.isTor) signals.push('Tor');
  if (f.isVpn) signals.push('VPN');
  if (f.isProxy) signals.push('proxy');

  if (signals.length > 0) {
    return `${signals.join(' / ')} detected across ${providerCount} providers.`;
  }
  if (result.threat?.riskLevel === 'high' || result.threat?.riskLevel === 'medium') {
    return `Elevated threat signals across ${providerCount} providers.`;
  }
  return `No threat signals across ${providerCount} providers.`;
}

/**
 * VerdictCard — the signature Lookup-screen result surface (spec §6).
 *
 * Wraps the live ConsensusCore in an accent-tinted GlassPanel, forwarding the
 * streaming state 1:1. The verdict word stays in live-count mode (verdict=null)
 * until the stream finishes, then snaps to the resolved verdict.
 */
export function VerdictCard({
  result,
  progress,
  total,
  completedProviders,
  isStreaming,
  fromCache,
  className,
}: VerdictCardProps) {
  const resolvedVerdict = deriveVerdict(result);
  // Keep the orb in live-count mode while streaming.
  const verdict: Verdict | null = isStreaming ? null : resolvedVerdict;

  const accent: 'signal' | 'amber' | 'alert' =
    resolvedVerdict === 'malicious'
      ? 'alert'
      : resolvedVerdict === 'suspicious'
        ? 'amber'
        : 'signal';

  const providers = result?.metadata?.providers ?? [];
  const providerCount = result?.metadata?.providersQueried ?? providers.length;

  const sourceVariant = result
    ? resolveSourceVariant(result.metadata?.source, fromCache)
    : null;

  // C2: a stale record is being refreshed in the background — the whole card,
  // not just the badge, should read "refreshing". An amber ambient glow is
  // layered on; for a malicious(alert) card we keep the alert glow dominant so
  // the threat signal is never softened by the refresh tint.
  const isStale = result?.metadata?.source === 'stale';
  const staleGlow =
    isStale && accent !== 'alert'
      ? 'shadow-[0_8px_40px_rgb(0_0_0/0.4),0_0_70px_-18px_rgb(var(--amber)/0.4)]'
      : '';

  const summary = result ? buildSummary(result, providerCount) : '';

  // C4 "N of M providers unavailable" line.
  // Reliable only when both providersQueried and providersSucceeded are present.
  // Falls back to filtering the providers array; suppressed when the array is
  // empty (cache hits arrive before provider details populate).
  const queried = result?.metadata?.providersQueried;
  const succeeded = result?.metadata?.providersSucceeded;
  const unavailableCount =
    queried !== undefined && succeeded !== undefined
      ? queried - succeeded
      : providers.length > 0
        ? providers.filter((p) => !p.success).length
        : 0;
  const unavailableTotal =
    queried !== undefined ? queried : providers.length > 0 ? providers.length : 0;

  return (
    <GlassPanel
      ambient
      accent={accent}
      data-stale={isStale ? 'true' : undefined}
      className={`flex flex-col items-center gap-5 rounded-3xl p-6 sm:p-8 ${staleGlow} ${className ?? ''}`}
    >
      <ConsensusCore
        completedProviders={completedProviders}
        progress={progress}
        total={total}
        verdict={verdict}
        isStreaming={isStreaming}
      />

      <div className="flex w-full flex-col items-center gap-2 text-center">
        {result ? (
          <span className="font-mono text-lg tracking-tight text-text sm:text-xl">
            {result.ip}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="h-6 w-40 animate-pulse rounded-pill bg-glass/50"
          />
        )}

        {summary && (
          <p className="max-w-prose font-display text-sm text-text-muted">{summary}</p>
        )}

        {/* C2: subtle re-scan shimmer while a stale record refreshes in the
            background. Motion is gated off under prefers-reduced-motion (the
            global rule neutralises animate-shimmer), leaving a static amber bar
            + the "re-scanning" caption so the affordance survives colorblind +
            reduced-motion users. Suppressed during the live stream. */}
        {isStale && !isStreaming && (
          <div
            className="mt-1 flex w-full max-w-xs flex-col items-center gap-1.5"
            aria-live="polite"
          >
            <span
              aria-hidden="true"
              className="h-0.5 w-full animate-shimmer rounded-pill bg-amber/30"
            />
            <span className="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-amber">
              Re-scanning…
            </span>
          </div>
        )}

        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {sourceVariant && <StatusBadge variant={sourceVariant} />}

          {isStreaming ? (
            <span
              aria-live="polite"
              aria-atomic="true"
              className="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-text-muted"
            >
              {progress}/{total} providers reported
            </span>
          ) : (
            result &&
            unavailableCount > 0 && (
              <span className="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-text-muted">
                {unavailableCount} of {unavailableTotal} providers unavailable —
                verdict from {Math.max(0, unavailableTotal - unavailableCount)} source
                {unavailableTotal - unavailableCount === 1 ? '' : 's'}
              </span>
            )
          )}
        </div>
      </div>
    </GlassPanel>
  );
}
