import { useState, lazy, Suspense } from 'react';
import type { CorrelatedIpRecord, ProviderResult } from '@ipintel/shared';
import { CopyButton } from './CopyButton.js';
import { ExportButton } from './ExportButton.js';
import { AIAnalysis } from './AIAnalysis.js';
import { GlassPanel } from './glass/GlassPanel.js';
import { MetricTile } from './glass/MetricTile.js';
import { StatusBadge, type StatusVariant } from './glass/StatusBadge.js';
import { FlagChip } from './glass/FlagChip.js';
import { ProviderRow, type ProviderStatus } from './glass/ProviderRow.js';
import type { LlmStatus } from '../hooks/useStreamingLookup.js';
import { hasRenderableCoordinates } from '../utils/coordinates.js';

// Lazy load map component (heavy dependency)
const MapView = lazy(() => import('./MapView.js').then((m) => ({ default: m.MapView })));

interface ResultsSectionProps {
  result: CorrelatedIpRecord | null;
  error: string | null;
  /** Async AI analysis lifecycle (contract C1). Defaults to 'idle' for non-streaming callers. */
  llmStatus?: LlmStatus;
}

/** Map a record source enum to the StatusBadge variant (spec §4 / VerdictCard rule 5). */
function sourceToVariant(source?: string): StatusVariant {
  switch (source) {
    case 'cache':
      return 'cache';
    case 'db':
      return 'db';
    case 'stale':
      return 'stale';
    case 'live':
    default:
      return 'live';
  }
}

/** Map a record risk level to the StatusBadge risk variant. */
function riskToVariant(level?: 'low' | 'medium' | 'high'): StatusVariant {
  switch (level) {
    case 'high':
      return 'risk-high';
    case 'medium':
      return 'risk-medium';
    case 'low':
    default:
      return 'risk-low';
  }
}

/** Per-provider status mapping (contract C3): timed-out is distinct from failed. */
function providerStatus(provider: ProviderResult): ProviderStatus {
  if (provider.success) return 'success';
  if (provider.timedOut) return 'timedOut';
  return 'failed';
}

function formatTtl(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h`;
  return `${Math.floor(seconds / 60)}m`;
}

export function ResultsSection({ result, error, llmStatus = 'idle' }: ResultsSectionProps) {
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(new Set());
  const [showConflicts, setShowConflicts] = useState(false);

  if (error) {
    return (
      <section className="container mx-auto px-4 py-8">
        <div className="mx-auto max-w-4xl">
          <GlassPanel accent="alert" ambient className="rounded-panel p-6">
            <div className="flex items-start space-x-4">
              <div className="flex-shrink-0">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-alert/15">
                  <svg
                    className="h-6 w-6 text-alert"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                </div>
              </div>
              <div className="flex-1">
                <h3 className="mb-2 font-display text-lg font-semibold uppercase tracking-tight text-alert">
                  Lookup Failed
                </h3>
                <p className="leading-relaxed text-text-muted">{error}</p>
              </div>
            </div>
          </GlassPanel>
        </div>
      </section>
    );
  }

  if (!result) return null;

  const toggleProvider = (provider: string) => {
    setExpandedProviders((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) {
        next.delete(provider);
      } else {
        next.add(provider);
      }
      return next;
    });
  };

  const source = result.metadata?.source || 'live';
  const providers = result.metadata?.providers ?? [];
  const conflicts = result.metadata?.conflicts ?? [];

  const locationParts = [
    result.location?.city,
    result.location?.region,
    result.location?.country,
  ].filter(Boolean);

  const hasThreat =
    result.threat?.riskLevel !== undefined || result.threat?.abuseScore !== undefined;

  // C1 AI-analysis seam: derive a single presentation state for the panel.
  const llmAnalysis = result.metadata?.llmAnalysis;
  const aiPanelState: 'ready' | 'analyzing' | 'unavailable' = llmAnalysis
    ? 'ready'
    : llmStatus === 'unavailable'
      ? 'unavailable'
      : 'analyzing';

  return (
    <section className="container mx-auto px-4 py-8">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* ── Summary panel ── */}
        <GlassPanel accent="signal" ambient className="rounded-panel p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex items-center space-x-3">
                <h3 className="truncate font-display text-2xl font-bold text-text">{result.ip}</h3>
                <CopyButton text={result.ip} label="IP Address" />
              </div>
              {result.asn && result.org && (
                <p className="font-mono text-sm text-text-muted">
                  {result.asn} · {result.org}
                </p>
              )}
            </div>
            <div className="flex items-center space-x-3">
              <ExportButton result={result} />
              <div className="flex flex-col items-end space-y-2">
                <StatusBadge variant={sourceToVariant(source)} />
                {result.metadata?.ttlSeconds !== undefined && (
                  <span className="font-mono text-xs text-text-muted">
                    TTL: {formatTtl(result.metadata.ttlSeconds)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {locationParts.length > 0 && (
            <p className="font-mono text-sm text-text-muted">{locationParts.join(', ')}</p>
          )}
          {result.location?.timezone && (
            <p className="mt-1 font-mono text-sm text-text-muted">{result.location.timezone}</p>
          )}
        </GlassPanel>

        {/* ── GEO panel ── */}
        {(locationParts.length > 0 || hasRenderableCoordinates(result.location)) && (
          <GlassPanel accent="scan" className="animate-panel-in rounded-panel p-6">
            <h4 className="mb-4 flex items-center space-x-2 font-display text-lg font-semibold uppercase tracking-tight text-text">
              <svg
                className="h-5 w-5 text-scan"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
              <span>Geolocation</span>
            </h4>

            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {result.location?.country && (
                <MetricTile label="country" value={result.location.country} accent="scan" />
              )}
              {result.location?.city && (
                <MetricTile label="city" value={result.location.city} />
              )}
              {result.location?.region && (
                <MetricTile label="region" value={result.location.region} />
              )}
              {result.location?.accuracy && (
                <MetricTile label="accuracy" value={result.location.accuracy} />
              )}
            </div>

            {hasRenderableCoordinates(result.location) && (
              <Suspense
                fallback={<div className="h-64 animate-pulse rounded-panel bg-glass/40" />}
              >
                <MapView
                  latitude={result.location.coordinates.lat}
                  longitude={result.location.coordinates.lon}
                  city={result.location.city}
                  country={result.location.country}
                  ip={result.ip}
                />
              </Suspense>
            )}
          </GlassPanel>
        )}

        {/* ── THREAT panel ── */}
        {hasThreat && (
          <GlassPanel
            accent={
              result.threat?.riskLevel === 'high'
                ? 'alert'
                : result.threat?.riskLevel === 'medium'
                  ? 'amber'
                  : 'signal'
            }
            className="animate-panel-in rounded-panel p-6"
          >
            <h4 className="mb-4 font-display text-lg font-semibold uppercase tracking-tight text-text">
              Threat Intelligence
            </h4>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch">
              {result.threat?.abuseScore !== undefined && (
                <div className="sm:w-48">
                  <MetricTile
                    label="abuse score"
                    value={result.threat.abuseScore}
                    unit="/100"
                    accent={
                      result.threat?.riskLevel === 'high'
                        ? 'alert'
                        : result.threat?.riskLevel === 'medium'
                          ? 'amber'
                          : 'signal'
                    }
                  />
                </div>
              )}
              {result.threat?.riskLevel && (
                <div className="flex items-center">
                  <StatusBadge variant={riskToVariant(result.threat.riskLevel)} />
                </div>
              )}
            </div>
          </GlassPanel>
        )}

        {/* ── FLAGS panel ── */}
        <GlassPanel accent="scan" className="animate-panel-in rounded-panel p-6">
          <h4 className="mb-4 font-display text-lg font-semibold uppercase tracking-tight text-text">
            Network Flags
          </h4>
          <div className="flex flex-wrap gap-3">
            <FlagChip label="VPN" active={!!result.flags?.isVpn} />
            <FlagChip label="Proxy" active={!!result.flags?.isProxy} />
            <FlagChip label="Tor" active={!!result.flags?.isTor} />
            <FlagChip label="Hosting" active={!!result.flags?.isHosting} />
            <FlagChip label="Mobile" active={!!result.flags?.isMobile} />
          </div>

          {result.flags?.isVpn && result.flags?.vpnProvider && (
            <div className="mt-4 flex items-center space-x-2 border-t border-border pt-4">
              <span className="font-mono text-xs uppercase tracking-[0.06em] text-text-muted">
                VPN Provider
              </span>
              <span className="font-mono text-sm font-semibold text-scan">
                {result.flags.vpnProvider}
              </span>
            </div>
          )}
        </GlassPanel>

        {/* ── Provider Details panel ── */}
        <GlassPanel accent="signal" className="animate-panel-in rounded-panel p-6">
          <h4 className="mb-4 font-display text-lg font-semibold uppercase tracking-tight text-text">
            Provider Details
          </h4>

          <div className="space-y-2">
            {providers.map((provider) => {
              const expanded = expandedProviders.has(provider.provider);
              return (
                <div key={provider.provider} className="space-y-2">
                  <ProviderRow
                    provider={provider.provider}
                    latencyMs={provider.latencyMs}
                    status={providerStatus(provider)}
                    expanded={expanded}
                    onToggle={() => toggleProvider(provider.provider)}
                  />
                  {expanded && (
                    <div className="rounded-panel border border-border bg-glass/40 px-4 py-3">
                      {provider.error ? (
                        <p className="font-mono text-sm text-alert">Error: {provider.error}</p>
                      ) : (
                        <pre className="scrollbar-thin overflow-x-auto font-mono text-xs text-text-muted">
                          {JSON.stringify(provider.raw, null, 2)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {conflicts.length > 0 && (
            <div className="mt-4 border-t border-border pt-4">
              <button
                onClick={() => setShowConflicts((v) => !v)}
                aria-expanded={showConflicts}
                className="flex items-center space-x-2 rounded-pill font-mono text-sm text-amber transition-colors hover:text-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber/60"
              >
                <span aria-hidden="true">⚠</span>
                <span>
                  {conflicts.length} Conflict
                  {conflicts.length > 1 ? 's' : ''} Detected
                </span>
                <span aria-hidden="true">{showConflicts ? '▼' : '▶'}</span>
              </button>

              {showConflicts && (
                <div className="mt-3 space-y-2">
                  {conflicts.map((conflict, idx) => (
                    <div
                      key={idx}
                      className="rounded-panel border border-amber/30 bg-glass/40 p-3"
                    >
                      <p className="mb-2 font-mono text-sm font-medium text-text">
                        Field: {conflict.field}
                      </p>
                      <p className="mb-2 font-mono text-xs text-text-muted">
                        Resolved: {String(conflict.resolved)} ({conflict.reason})
                      </p>
                      <div className="space-y-1 font-mono text-xs text-text-muted">
                        {conflict.values.map((val, i) => (
                          <div key={i}>
                            • {String(val.value)} ({val.providers.join(', ')})
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </GlassPanel>

        {/* ── AI Analysis (restyled in TB-2; wrapped in glass here) ── */}
        {/* C1 hydration point: TB-2 fills this skeleton when the llm_analysis SSE event lands */}
        <GlassPanel accent="scan" className="rounded-panel p-6">
          {aiPanelState === 'ready' && llmAnalysis ? (
            <AIAnalysis analysis={llmAnalysis} />
          ) : aiPanelState === 'unavailable' ? (
            <div className="flex items-center gap-3" role="status">
              <span aria-hidden="true" className="text-text-muted">
                ◌
              </span>
              <p className="font-mono text-xs text-text-muted">
                AI analysis unavailable for this lookup.
              </p>
            </div>
          ) : (
            <div
              className="flex flex-col gap-3"
              aria-busy="true"
              aria-label="Analyzing threat intelligence"
            >
              <div className="h-4 w-48 animate-shimmer rounded-pill bg-glass/40" />
              <div className="h-3 w-full animate-shimmer rounded-pill bg-glass/30" />
              <div className="h-3 w-5/6 animate-shimmer rounded-pill bg-glass/30" />
              <p className="mt-1 font-mono text-xs text-text-muted">
                Analyzing threat intelligence…
              </p>
            </div>
          )}
        </GlassPanel>

        {/* ── Metadata footer ── */}
        {result.metadata && (
          <div className="text-center font-mono text-xs text-text-muted">
            {result.metadata.createdAt && result.metadata.updatedAt && (
              <p>
                Created: {new Date(result.metadata.createdAt).toLocaleString()} | Updated:{' '}
                {new Date(result.metadata.updatedAt).toLocaleString()}
              </p>
            )}
            {result.metadata.providersSucceeded !== undefined &&
              result.metadata.providersQueried !== undefined && (
                <p className="mt-1">
                  {result.metadata.providersSucceeded}/{result.metadata.providersQueried} providers
                  succeeded
                </p>
              )}
          </div>
        )}
      </div>
    </section>
  );
}
