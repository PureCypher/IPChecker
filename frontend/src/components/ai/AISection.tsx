import type { ReactNode } from 'react';

interface AISectionProps {
  /** Mono uppercase section label (spec §2 type). */
  title: ReactNode;
  /** Optional leading glyph rendered before the title. */
  icon?: ReactNode;
  children: ReactNode;
}

/**
 * AISection — a labelled block inside the AIAnalysis panel.
 *
 * Renders a mono, uppercase, letter-spaced header (Cyber-Glass data type) above
 * its content. Purely presentational; no surface of its own so callers control
 * whether the body sits on a glass sub-surface.
 */
export function AISection({ title, icon, children }: AISectionProps) {
  return (
    <section className="mb-6">
      <h5 className="mb-2 flex items-center font-mono text-xs uppercase tracking-[0.06em] text-text-muted">
        {icon}
        {title}
      </h5>
      {children}
    </section>
  );
}

/**
 * Shared glass sub-surface used for prose/detail blocks within a section.
 * A quiet frosted panel that floats above the receded background (spec §2).
 */
export function AISurface({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-panel border border-border bg-glass/40 p-4 backdrop-blur-sm ${className}`}
    >
      {children}
    </div>
  );
}
