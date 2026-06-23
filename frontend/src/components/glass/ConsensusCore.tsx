import { useMemo } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';

export type Verdict = 'clean' | 'suspicious' | 'malicious';

export interface CompletedProvider {
  name: string;
  success: boolean;
}

export interface ConsensusCoreProps {
  /** Providers that have reported back so far (drives node ignition order). */
  completedProviders: CompletedProvider[];
  /** Number of providers completed (authoritative count for the consensus ring). */
  progress: number;
  /** Total provider nodes encircling the orb. */
  total: number;
  /** Resolved verdict once the lookup finishes; null while undecided. */
  verdict: Verdict | null;
  /** Whether the lookup is actively streaming. */
  isStreaming: boolean;
  className?: string;
}

interface VerdictStyle {
  /** Tailwind text color for the verdict word. */
  text: string;
  /** Glow color expressed via the design-token CSS var (rgb triple). */
  glowVar: string;
  /** Human-readable verdict word (Chakra Petch display). */
  word: string;
  /** Distinct glyph so color is never the only signal (spec §7). */
  glyph: string;
}

const VERDICT_STYLES: Record<Verdict, VerdictStyle> = {
  clean: {
    text: 'text-signal',
    glowVar: 'var(--signal)',
    word: 'CLEAN',
    glyph: '✓',
  },
  suspicious: {
    text: 'text-amber',
    glowVar: 'var(--amber)',
    word: 'SUSPICIOUS',
    glyph: '!',
  },
  malicious: {
    text: 'text-alert',
    glowVar: 'var(--alert)',
    word: 'MALICIOUS',
    glyph: '✕',
  },
};

const RING_RADIUS = 46; // percent of half-size; keeps nodes inside the box
const SCAN_VAR = 'var(--scan)';
const MUTED_VAR = 'var(--text-muted)';

function clampProgress(progress: number, total: number): number {
  if (total <= 0) return 0;
  const safe = Math.max(0, Math.min(progress, total));
  return safe;
}

/**
 * The signature "Live Consensus Core" (spec §3).
 *
 * A ring of `total` provider nodes encircles a frosted verdict orb. Each node
 * ignites (scan-cyan pulse via the `ignite` keyframe) as its provider completes,
 * lit in completion order. A consensus ring fills proportionally to
 * `progress / total`. At rest (verdict set, not streaming) a slow conic radar
 * sweep rotates behind the orb and the verdict word snaps in (Chakra Petch).
 *
 * Accessibility: color is never the only signal — the verdict carries a word and
 * a glyph, and the whole core exposes an aria-label progress/verdict summary.
 * All motion (radar sweep, node ignition) is gated globally behind
 * `prefers-reduced-motion`; the resting visual state is each element's default,
 * so reduced-motion users see nodes in final state + a static verdict.
 */
export function ConsensusCore({
  completedProviders,
  progress,
  total,
  verdict,
  isStreaming,
  className,
}: ConsensusCoreProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const completed = clampProgress(progress, total);
  const fraction = total > 0 ? completed / total : 0;
  const atRest = !isStreaming && verdict !== null;

  const nodes = useMemo(() => {
    return Array.from({ length: Math.max(0, total) }, (_, index) => {
      const angle = (index / Math.max(1, total)) * 360 - 90;
      const rad = (angle * Math.PI) / 180;
      const left = 50 + RING_RADIUS * Math.cos(rad);
      const top = 50 + RING_RADIUS * Math.sin(rad);
      // Light up the first `completed` nodes in order.
      const isLit = index < completed;
      // The single most-recently-completed node ignites (scan pulse) while streaming.
      const isIgniting = isStreaming && index === completed - 1;
      const provider = completedProviders[index];
      return { index, left, top, isLit, isIgniting, provider };
    });
  }, [total, completed, isStreaming, completedProviders]);

  const style = verdict ? VERDICT_STYLES[verdict] : null;
  const orbGlowVar = style ? style.glowVar : SCAN_VAR;
  const ringDeg = Math.round(fraction * 360);

  const ariaLabel = verdict
    ? `Consensus verdict ${VERDICT_STYLES[verdict].word.toLowerCase()}, ${completed} of ${total} providers reported`
    : `Awaiting consensus, ${completed} of ${total} providers reported`;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      data-verdict={verdict ?? 'pending'}
      data-streaming={isStreaming ? 'true' : 'false'}
      className={`glass relative isolate mx-auto aspect-square w-full max-w-[20rem] overflow-hidden ${
        className ?? ''
      }`}
    >
      {/*
       * At-rest radar sweep behind the orb (live-monitoring signal).
       * Rendered only when motion is allowed — under prefers-reduced-motion a
       * static full glow ring replaces the wedge so nothing reads as a frozen sweep.
       * The central orb always resolves verdict color + word regardless of motion pref.
       */}
      {atRest && !prefersReducedMotion && (
        <div
          aria-hidden="true"
          className="animate-radar absolute inset-0 z-0 rounded-full"
          style={{
            background: `conic-gradient(from 0deg, transparent 0deg, rgb(${orbGlowVar} / 0.18) 40deg, transparent 90deg)`,
            maskImage: 'radial-gradient(circle, black 60%, transparent 72%)',
            WebkitMaskImage: 'radial-gradient(circle, black 60%, transparent 72%)',
          }}
        />
      )}
      {/* Reduced-motion substitute — uniform static glow ring; no wedge, no sweep. */}
      {atRest && prefersReducedMotion && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-0 rounded-full"
          style={{
            background: `radial-gradient(circle, transparent 55%, rgb(${orbGlowVar} / 0.12) 65%, transparent 75%)`,
          }}
        />
      )}

      {/* Consensus ring — fills clockwise from the top via conic-gradient. */}
      <div
        aria-hidden="true"
        className="absolute inset-[14%] z-10 rounded-full"
        style={{
          background: `conic-gradient(from -90deg, rgb(${orbGlowVar} / 0.85) ${ringDeg}deg, rgb(${MUTED_VAR} / 0.12) ${ringDeg}deg)`,
          maskImage: 'radial-gradient(circle, transparent 70%, black 72%, black 78%, transparent 80%)',
          WebkitMaskImage:
            'radial-gradient(circle, transparent 70%, black 72%, black 78%, transparent 80%)',
        }}
      />

      {/* Provider nodes ring. */}
      <div aria-hidden="true" className="absolute inset-0 z-20">
        {nodes.map((node) => {
          const litColor = node.provider && node.provider.success === false ? 'var(--alert)' : SCAN_VAR;
          return (
            <span
              key={node.index}
              className={`absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                !prefersReducedMotion && node.isIgniting ? 'animate-ignite' : ''
              }`}
              style={{
                left: `${node.left}%`,
                top: `${node.top}%`,
                backgroundColor: node.isLit ? `rgb(${litColor})` : `rgb(${MUTED_VAR} / 0.28)`,
                boxShadow: node.isLit ? `0 0 8px 1px rgb(${litColor} / 0.55)` : 'none',
              }}
            />
          );
        })}
      </div>

      {/* Central frosted orb + verdict.
          Deliberately uses tighter `backdrop-blur-md` (not the full 20px panel blur)
          so the verdict word remains crisp and legible at small orb sizes. */}
      <div className="absolute inset-[26%] z-30 flex flex-col items-center justify-center rounded-full bg-glass/60 text-center backdrop-blur-md">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            boxShadow: `inset 0 0 24px rgb(${orbGlowVar} / ${verdict ? 0.35 : 0.15}), 0 0 32px rgb(${orbGlowVar} / ${
              verdict ? 0.3 : 0.12
            })`,
          }}
        />
        {style ? (
          <>
            <span
              aria-hidden="true"
              className={`font-display text-2xl leading-none ${style.text}`}
            >
              {style.glyph}
            </span>
            <span
              className={`mt-1 px-1 font-display text-sm font-semibold uppercase tracking-[0.04em] ${style.text}`}
            >
              {style.word}
            </span>
          </>
        ) : (
          <span className="font-mono text-sm tracking-[0.06em] text-text-muted">
            {completed}
            <span className="text-text-muted/60">/{total}</span>
          </span>
        )}
      </div>
    </div>
  );
}
