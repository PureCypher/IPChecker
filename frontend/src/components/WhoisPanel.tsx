import { useState } from 'react';
import { useWhoisLookup } from '../hooks/useWhoisLookup.js';
import { GlassPanel } from './glass/GlassPanel.js';
import { StatusBadge } from './glass/StatusBadge.js';
import { WhoisSearchBar } from './Whois/WhoisSearchBar.js';
import { WhoisDataTable } from './Whois/WhoisDataTable.js';
import { LlmAnalysisSection } from './Whois/LlmAnalysisSection.js';

// ── Loading skeleton ──────────────────────────────────────────────────────────

function WhoisLoadingSkeleton() {
  return (
    <GlassPanel className="p-6 animate-pulse space-y-4" aria-busy="true" aria-label="Loading WHOIS data">
      <div className="h-3 bg-border/40 rounded w-1/3" />
      <div className="h-3 bg-border/40 rounded w-2/3" />
      <div className="h-3 bg-border/40 rounded w-1/2" />
    </GlassPanel>
  );
}

// ── Error card ────────────────────────────────────────────────────────────────

function WhoisErrorCard({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <GlassPanel accent="alert" className="p-6">
      <div className="flex items-start gap-3">
        <svg
          className="w-5 h-5 text-alert shrink-0 mt-0.5"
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
        <div className="flex-1 min-w-0">
          <p className="font-mono text-sm font-semibold text-alert uppercase tracking-wider">
            Lookup Failed
          </p>
          <p className="font-sans text-sm text-text-muted mt-1">{message}</p>
        </div>
      </div>
      <button
        onClick={onDismiss}
        className="mt-4 font-mono text-xs text-scan hover:text-scan/80 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-scan/50 rounded"
        aria-label="Dismiss error and retry"
      >
        Dismiss
      </button>
    </GlassPanel>
  );
}

// ── Cache indicator ───────────────────────────────────────────────────────────

function CacheIndicator({ cached, cachedAt }: { cached: boolean; cachedAt: string | null }) {
  if (cached) {
    const title = cachedAt ? `Cached at: ${new Date(cachedAt).toLocaleString()}` : undefined;
    return (
      <span title={title}>
        <StatusBadge variant="cache" label="cached" />
      </span>
    );
  }
  return <StatusBadge variant="live" label="live" />;
}

// ── Raw WHOIS accordion ───────────────────────────────────────────────────────

function RawWhoisAccordion({ rawWhois }: { rawWhois: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-4 pt-4 border-t border-border">
      <button
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-2 font-mono text-xs text-text-muted hover:text-text uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-scan/40 rounded"
        aria-expanded={open}
        aria-controls="raw-whois-content"
      >
        <svg
          className={`w-3 h-3 transition-transform ${open ? 'rotate-90' : ''}`}
          fill="currentColor"
          viewBox="0 0 20 20"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M7.293 4.293a1 1 0 011.414 0L14 9.586l-5.293 5.293a1 1 0 01-1.414-1.414L11.172 9.586 6.293 5.707a1 1 0 010-1.414z"
            clipRule="evenodd"
          />
        </svg>
        <span>Raw WHOIS Data</span>
      </button>
      {open && (
        <pre
          id="raw-whois-content"
          className="mt-3 p-4 bg-void border border-border rounded-panel font-mono text-xs text-text-muted overflow-x-auto max-h-96 overflow-y-auto"
        >
          {rawWhois}
        </pre>
      )}
    </div>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────

function WhoisEmptyState() {
  return (
    <GlassPanel className="py-14 flex flex-col items-center gap-4 text-center">
      <svg
        className="w-12 h-12 text-text-muted"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.5}
          d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
        />
      </svg>
      <p className="font-sans text-sm text-text-muted max-w-xs">
        Enter an IP address or domain name to look up WHOIS registration data
      </p>
    </GlassPanel>
  );
}

// ── Main panel ────────────────────────────────────────────────────────────────

export function WhoisPanel() {
  const { result, isLoading, error, lookup, clear } = useWhoisLookup();

  return (
    <div className="space-y-6">
      <WhoisSearchBar onSearch={lookup} isLoading={isLoading} />

      {isLoading && <WhoisLoadingSkeleton />}

      {error && <WhoisErrorCard message={error} onDismiss={clear} />}

      {result && !isLoading && (
        <div className="space-y-6 animate-panel-in">
          {/* WHOIS data card */}
          <GlassPanel className="p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-display text-xl font-bold text-text">{result.target}</h3>
              <CacheIndicator cached={result.cached} cachedAt={result.cachedAt} />
            </div>

            {result.whoisError && (
              <div className="flex items-center gap-2 px-4 py-3 mb-4 bg-alert/10 border border-alert/30 rounded-panel">
                <svg
                  className="w-4 h-4 text-alert shrink-0"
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
                <p className="font-mono text-xs text-alert">WHOIS Error: {result.whoisError}</p>
              </div>
            )}

            {result.whoisData && Object.keys(result.whoisData).length > 0 && (
              <>
                <p className="section-heading mb-3">REGISTRATION DATA</p>
                <WhoisDataTable data={result.whoisData} />
              </>
            )}

            {/* Verified badge — shown when data is present and not errored */}
            {result.whoisData && !result.whoisError && (
              <div className="mt-4 flex items-center gap-2">
                <StatusBadge variant="live" label="verified" />
              </div>
            )}

            {result.rawWhois && <RawWhoisAccordion rawWhois={result.rawWhois} />}
          </GlassPanel>

          {/* LLM analysis */}
          {result.llmAnalysis && <LlmAnalysisSection analysis={result.llmAnalysis} />}

          {/* LLM error notice */}
          {result.llmError && !result.llmAnalysis && (
            <GlassPanel accent="amber" className="p-4 flex items-center gap-3">
              <svg
                className="w-4 h-4 text-amber shrink-0"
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
              <p className="font-sans text-sm text-amber">
                AI analysis unavailable: {result.llmError}
              </p>
            </GlassPanel>
          )}
        </div>
      )}

      {!result && !isLoading && !error && <WhoisEmptyState />}
    </div>
  );
}
