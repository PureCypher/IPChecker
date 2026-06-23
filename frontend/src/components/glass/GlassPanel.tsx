import { forwardRef } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';

/**
 * Accent tint applied to the panel's inner ring / hairline edge.
 * Maps to the Cyber-Glass signal palette.
 */
export type GlassAccent = 'signal' | 'scan' | 'amber' | 'alert';

export interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  /** Accent tint for the inner ring + edge. Defaults to `signal`. */
  accent?: GlassAccent;
  /**
   * Adds a subtle ambient glow + entrance animation behind the frosted surface.
   * Respects `prefers-reduced-motion` (entrance animation is disabled globally).
   */
  ambient?: boolean;
  /** Extra Tailwind utilities layered on top of the `.glass` treatment. */
  className?: string;
  children?: ReactNode;
}

/**
 * Per-accent border + ring utilities. Color is never the only signal —
 * consumers pair this with iconography/text; the tint is decorative emphasis.
 */
const ACCENT_EDGE: Record<GlassAccent, string> = {
  signal: 'border-signal/15 ring-signal/10',
  scan: 'border-scan/15 ring-scan/10',
  amber: 'border-amber/15 ring-amber/10',
  alert: 'border-alert/15 ring-alert/10',
};

const ACCENT_AMBIENT: Record<GlassAccent, string> = {
  signal: 'shadow-[0_8px_40px_rgb(0_0_0/0.4),0_0_60px_-20px_rgb(var(--signal)/0.35)]',
  scan: 'shadow-[0_8px_40px_rgb(0_0_0/0.4),0_0_60px_-20px_rgb(var(--scan)/0.35)]',
  amber: 'shadow-[0_8px_40px_rgb(0_0_0/0.4),0_0_60px_-20px_rgb(var(--amber)/0.35)]',
  alert: 'shadow-[0_8px_40px_rgb(0_0_0/0.4),0_0_60px_-20px_rgb(var(--alert)/0.35)]',
};

/**
 * GlassPanel — the base frosted surface of the Elevated Cyber-Glass system (§4).
 *
 * A `div` wrapper carrying the `.glass` treatment (frosted base + backdrop blur +
 * inner signal ring + elevation). Forwards a ref so composing panels can measure
 * or animate it. Other primitives (VerdictCard, MetricTile, ProviderRow, …) build
 * on this.
 */
export const GlassPanel = forwardRef<HTMLDivElement, GlassPanelProps>(function GlassPanel(
  { accent = 'signal', ambient = false, className = '', children, ...rest },
  ref
) {
  const edge = ACCENT_EDGE[accent];
  const ambientGlow = ambient ? ACCENT_AMBIENT[accent] : '';
  const entrance = ambient ? 'animate-panel-in' : '';

  const classes = [
    'glass',
    // ring-1 paints the accent inner ring; border-* overrides the .glass hairline tint.
    'ring-1 ring-inset border',
    edge,
    ambientGlow,
    entrance,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={ref} data-accent={accent} className={classes} {...rest}>
      {children}
    </div>
  );
});
