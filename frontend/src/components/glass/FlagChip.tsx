/**
 * FlagChip — Elevated Cyber-Glass primitive (spec §4).
 *
 * Replaces the emoji ✅/❌ flag indicators. A glass chip pairing an inline
 * hexagon glyph with a label. When `active`, the chip is tinted/ringed in the
 * flag's color and shows a FILLED hexagon; when inactive it renders a muted
 * outline with an OUTLINE hexagon — so color is never the only signal (§7).
 *
 * Intentionally uses `bg-glass/40` (lightweight fill, no backdrop-blur) for the
 * inactive state — tiny pills would over-blur at this scale; the full `.glass`
 * treatment is reserved for panel-sized surfaces.
 */

export type FlagLabel = 'VPN' | 'Proxy' | 'Tor' | 'Hosting' | 'Mobile';

export type FlagColor = 'signal' | 'scan' | 'amber' | 'alert';

interface FlagChipProps {
  /** Which flag this chip represents. */
  label: FlagLabel;
  /** Whether the flag is set for the current IP. */
  active: boolean;
  /** Override the semantic color. Defaults are chosen per flag. */
  color?: FlagColor;
  /** Optional click handler — makes the chip an interactive toggle button. */
  onToggle?: (label: FlagLabel) => void;
}

/**
 * Sensible default colors per flag:
 * - Tor   → alert (anonymizing exit nodes are the highest-risk signal)
 * - VPN / Proxy → scan (data/network signal)
 * - Hosting → amber (suspicious-but-not-malicious datacenter origin)
 * - Mobile → signal (benign carrier network)
 */
const DEFAULT_COLOR_BY_FLAG: Record<FlagLabel, FlagColor> = {
  Tor: 'alert',
  VPN: 'scan',
  Proxy: 'scan',
  Hosting: 'amber',
  Mobile: 'signal',
};

/**
 * Static Tailwind class maps. Tailwind cannot see dynamically interpolated
 * class names, so every variant must appear literally.
 */
const ACTIVE_CLASSES: Record<FlagColor, string> = {
  signal: 'border-signal/40 bg-signal/10 text-signal ring-1 ring-signal/30',
  scan: 'border-scan/40 bg-scan/10 text-scan ring-1 ring-scan/30',
  amber: 'border-amber/40 bg-amber/10 text-amber ring-1 ring-amber/30',
  alert: 'border-alert/40 bg-alert/10 text-alert ring-1 ring-alert/30',
};

const FOCUS_CLASSES: Record<FlagColor, string> = {
  signal: 'focus-visible:ring-signal/60',
  scan: 'focus-visible:ring-scan/60',
  amber: 'focus-visible:ring-amber/60',
  alert: 'focus-visible:ring-alert/60',
};

const INACTIVE_CLASSES = 'border border-border bg-glass/40 text-text-muted';

interface HexagonGlyphProps {
  filled: boolean;
}

/** Inline hexagon SVG — filled when active, outline when inactive. */
function HexagonGlyph({ filled }: HexagonGlyphProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5 shrink-0"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={filled ? 0 : 1.75}
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2.5l8.25 4.75v9.5L12 21.5 3.75 16.75v-9.5L12 2.5z" />
    </svg>
  );
}

export function FlagChip({ label, active, color, onToggle }: FlagChipProps) {
  const resolvedColor: FlagColor = color ?? DEFAULT_COLOR_BY_FLAG[label];

  const stateClasses = active ? ACTIVE_CLASSES[resolvedColor] : INACTIVE_CLASSES;

  const baseClasses =
    'inline-flex items-center gap-1.5 rounded-pill px-3 py-1 font-mono text-xs uppercase tracking-[0.06em] transition-colors';

  const interactiveClasses = onToggle
    ? `cursor-pointer focus:outline-none focus-visible:ring-2 ${FOCUS_CLASSES[resolvedColor]}`
    : '';

  const className = `${baseClasses} ${stateClasses} ${interactiveClasses}`.trim();

  const stateLabel = active ? 'active' : 'inactive';
  const accessibleLabel = `${label} ${stateLabel}`;

  if (onToggle) {
    return (
      <button
        type="button"
        className={className}
        aria-pressed={active}
        aria-label={accessibleLabel}
        onClick={() => onToggle(label)}
      >
        <HexagonGlyph filled={active} />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <span className={className} role="status" aria-label={accessibleLabel}>
      <HexagonGlyph filled={active} />
      <span>{label}</span>
    </span>
  );
}
