export type StatusVariant =
  | 'live'
  | 'cache'
  | 'stale'
  | 'db'
  | 'risk-low'
  | 'risk-medium'
  | 'risk-high';

interface VariantStyle {
  /** Tailwind text color for label + dot tint base. */
  text: string;
  /** Tailwind border color (alpha form). */
  border: string;
  /** Tailwind background color for the dot. */
  dot: string;
  /** Default uppercase label rendered when no override is supplied. */
  label: string;
  /** Whether the leading dot pulses (motion-gated globally via prefers-reduced-motion). */
  pulse: boolean;
}

const VARIANT_STYLES: Record<StatusVariant, VariantStyle> = {
  live: {
    text: 'text-signal',
    border: 'border-signal/30',
    dot: 'bg-signal',
    label: 'live',
    pulse: false,
  },
  cache: {
    text: 'text-scan',
    border: 'border-scan/30',
    dot: 'bg-scan',
    label: 'cache',
    pulse: false,
  },
  stale: {
    text: 'text-amber',
    border: 'border-amber/30',
    dot: 'bg-amber',
    label: 'stale · refreshing',
    pulse: true,
  },
  db: {
    text: 'text-text-muted',
    border: 'border-border',
    dot: 'bg-text-muted',
    label: 'db',
    pulse: false,
  },
  'risk-low': {
    text: 'text-signal',
    border: 'border-signal/30',
    dot: 'bg-signal',
    label: 'risk low',
    pulse: false,
  },
  'risk-medium': {
    text: 'text-amber',
    border: 'border-amber/30',
    dot: 'bg-amber',
    label: 'risk medium',
    pulse: false,
  },
  'risk-high': {
    text: 'text-alert',
    border: 'border-alert/30',
    dot: 'bg-alert',
    label: 'risk high',
    pulse: false,
  },
};

export interface StatusBadgeProps {
  variant: StatusVariant;
  /** Optional override for the badge text; falls back to the variant's default label. */
  label?: string;
  className?: string;
}

/**
 * Mono uppercase pill with a leading status dot (design spec §4).
 *
 * Color is never the only signal: each variant carries a distinct text label,
 * so the badge stays colorblind-safe (spec §7). The `stale` variant pulses its
 * dot; all motion is globally gated behind `prefers-reduced-motion`, so the
 * resting (post-animation) state — a solid visible dot — is the default.
 *
 * Intentionally uses `bg-glass/40` (lightweight fill, no backdrop-blur) rather
 * than the full `.glass` treatment — tiny pills would over-blur at this scale.
 */
export function StatusBadge({ variant, label, className }: StatusBadgeProps) {
  const style = VARIANT_STYLES[variant];
  const text = label ?? style.label;

  return (
    <span
      role="status"
      data-variant={variant}
      className={`inline-flex items-center gap-1.5 rounded-pill border ${style.border} ${style.text} bg-glass/40 px-2.5 py-0.5 font-mono text-[0.7rem] uppercase tracking-[0.06em] leading-none ${
        className ?? ''
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot} ${
          style.pulse ? 'animate-pulse' : ''
        }`}
      />
      {text}
    </span>
  );
}
