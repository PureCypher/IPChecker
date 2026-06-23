type MetricAccent = 'signal' | 'scan' | 'amber' | 'alert';

interface MetricTileProps {
  /** Short descriptor, rendered scan-cyan mono uppercase (e.g. "abuse score"). */
  label: string;
  /** The headline number, rendered large in the display font (e.g. "0", "21"). */
  value: string | number;
  /** Optional trailing unit/denominator (e.g. "/100", "/26"). */
  unit?: string;
  /** Optional accent tint for the value + a faint top ring. Defaults to neutral text. */
  accent?: MetricAccent;
  /**
   * Opt-in entrance animation (`animate-panel-in`). Defaults to `false` to match
   * GlassPanel's opt-in entrance pattern — callers control when tiles animate in.
   */
  animate?: boolean;
  className?: string;
}

const ACCENT_VALUE_CLASS: Record<MetricAccent, string> = {
  signal: 'text-signal',
  scan: 'text-scan',
  amber: 'text-amber',
  alert: 'text-alert',
};

const ACCENT_RING_CLASS: Record<MetricAccent, string> = {
  signal: 'ring-signal/20',
  scan: 'ring-scan/20',
  amber: 'ring-amber/20',
  alert: 'ring-alert/20',
};

export function MetricTile({ label, value, unit, accent, animate = false, className = '' }: MetricTileProps) {
  const valueColor = accent ? ACCENT_VALUE_CLASS[accent] : 'text-text';
  const ring = accent ? `ring-1 ${ACCENT_RING_CLASS[accent]}` : '';
  const entrance = animate ? 'animate-panel-in' : '';

  return (
    <div
      className={`glass flex flex-col gap-2 p-4 ${ring} ${entrance} ${className}`.trim()}
    >
      <span className="font-mono text-[0.8rem] uppercase tracking-[0.06em] text-scan">
        {label}
      </span>
      <span className="flex items-baseline gap-1">
        <span className={`font-display text-3xl leading-none sm:text-4xl ${valueColor}`}>
          {value}
        </span>
        {unit && (
          <span className="font-mono text-sm text-text-muted" aria-hidden="true">
            {unit}
          </span>
        )}
      </span>
    </div>
  );
}
