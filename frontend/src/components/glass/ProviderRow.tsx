export type ProviderStatus = 'success' | 'timedOut' | 'failed';

interface ProviderRowProps {
  /** Provider name, rendered in monospace. */
  provider: string;
  /** Round-trip latency in milliseconds. Omit when unknown. */
  latencyMs?: number;
  /** Distinct status — drives glyph, color, and label. */
  status: ProviderStatus;
  /** When provided, the row becomes an expand affordance and calls back on activation. */
  onToggle?: () => void;
  /** Reflects expanded state for the optional expand affordance. */
  expanded?: boolean;
}

interface StatusPresentation {
  glyph: string;
  label: string;
  textClass: string;
  ringClass: string;
}

const STATUS_PRESENTATION: Record<ProviderStatus, StatusPresentation> = {
  success: {
    glyph: '✓',
    label: 'OK',
    textClass: 'text-signal',
    ringClass: 'border-signal/40 bg-signal/10',
  },
  timedOut: {
    glyph: '⏱',
    label: 'TIMEOUT',
    textClass: 'text-amber',
    ringClass: 'border-amber/40 bg-amber/10',
  },
  failed: {
    glyph: '✕',
    label: 'FAILED',
    textClass: 'text-alert',
    ringClass: 'border-alert/40 bg-alert/10',
  },
};

function formatLatency(latencyMs?: number): string {
  if (latencyMs === undefined || Number.isNaN(latencyMs)) {
    return '—';
  }
  return `${Math.round(latencyMs)}ms`;
}

export function ProviderRow({
  provider,
  latencyMs,
  status,
  onToggle,
  expanded,
}: ProviderRowProps) {
  const presentation = STATUS_PRESENTATION[status];
  const isInteractive = typeof onToggle === 'function';

  const content = (
    <>
      {/* Status glyph: icon + text so color is never the only signal */}
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-pill border text-sm ${presentation.ringClass} ${presentation.textClass}`}
        aria-hidden="true"
      >
        {presentation.glyph}
      </span>

      <span className="min-w-0 flex-1 truncate font-mono text-[0.85rem] text-text">
        {provider}
      </span>

      <span className={`shrink-0 font-mono text-[0.7rem] uppercase tracking-[0.06em] ${presentation.textClass}`}>
        {presentation.label}
      </span>

      <span className="shrink-0 font-mono text-[0.8rem] tabular-nums text-text-muted">
        {formatLatency(latencyMs)}
      </span>

      {isInteractive && (
        <span
          className="shrink-0 font-mono text-text-muted transition-transform"
          aria-hidden="true"
          style={{ transform: expanded ? 'rotate(90deg)' : 'none' }}
        >
          ›
        </span>
      )}
    </>
  );

  const accessibleLabel = `${provider}: ${presentation.label}, latency ${formatLatency(latencyMs)}`;
  const baseClass =
    'glass flex w-full items-center gap-3 px-4 py-2.5 text-left';
  // Matches the ring convention used across PillNav/FlagChip (spec §7 focus-visible uniformity).
  const focusClass =
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:ring-offset-void';

  if (isInteractive) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded ?? false}
        aria-label={accessibleLabel}
        className={`${baseClass} ${focusClass} transition-colors hover:bg-signal/[0.04]`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={baseClass} role="group" aria-label={accessibleLabel}>
      {content}
    </div>
  );
}
