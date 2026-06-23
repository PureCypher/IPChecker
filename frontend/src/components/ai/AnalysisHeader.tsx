import { getConfidenceBg, getConfidenceColor, getVerdictStyle } from './styles.js';

interface AnalysisHeaderProps {
  verdict?: string;
  confidence: number;
  modelUsed: string;
}

/**
 * AnalysisHeader — the AIAnalysis panel header (spec §3 catalog, section 1).
 *
 * Glass avatar + display title + model subtitle on the left; the data-driven
 * verdict badge (optional) and the always-present confidence pill on the right.
 */
export function AnalysisHeader({ verdict, confidence, modelUsed }: AnalysisHeaderProps) {
  return (
    <div className="mb-5 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-scan/30 bg-gradient-to-br from-scan/60 to-signal/40 ring-1 ring-inset ring-scan/20">
          <svg
            className="h-5 w-5 text-text"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
            />
          </svg>
        </div>
        <div>
          <h4 className="font-display text-lg font-semibold tracking-[-0.01em] text-text">
            AI Threat Analysis
          </h4>
          <p className="font-mono text-xs text-text-muted">Powered by {modelUsed}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {verdict && (
          <span
            className={`rounded-pill border px-3 py-1 font-mono text-sm font-bold uppercase tracking-[0.06em] ${getVerdictStyle(verdict)}`}
          >
            {verdict}
          </span>
        )}
        <div
          className={`rounded-pill px-3 py-1 font-mono text-sm font-medium ${getConfidenceBg(confidence)} ${getConfidenceColor(confidence)}`}
        >
          {confidence}% confidence
        </div>
      </div>
    </div>
  );
}
