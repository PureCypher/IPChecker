import type { WhoisLlmAnalysis } from '@ipintel/shared';
import { GlassPanel } from '../glass/GlassPanel.js';
import { StatusBadge } from '../glass/StatusBadge.js';

interface LlmAnalysisSectionProps {
  analysis: WhoisLlmAnalysis;
}

type ConfidenceLevel = 'high' | 'medium' | 'low';

function confidenceVariant(confidence: ConfidenceLevel) {
  if (confidence === 'high') return 'risk-low' as const;
  if (confidence === 'medium') return 'risk-medium' as const;
  return 'risk-high' as const;
}

function RegistrationFlagChip({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-pill px-3 py-1 font-mono text-xs font-medium bg-amber/10 text-amber border border-amber/30">
      <svg className="w-3 h-3 shrink-0" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
          clipRule="evenodd"
        />
      </svg>
      {label}
    </span>
  );
}

export function LlmAnalysisSection({ analysis }: LlmAnalysisSectionProps) {
  return (
    <GlassPanel accent="scan" className="p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className="w-8 h-8 rounded-full bg-scan/10 border border-scan/30 flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <svg className="w-4 h-4 text-scan" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
              />
            </svg>
          </div>
          <div>
            <h5 className="font-mono text-sm font-semibold text-scan uppercase tracking-wider">
              AI WHOIS Analysis
            </h5>
            <p className="font-sans text-xs text-text-muted">AI-generated assessment</p>
          </div>
        </div>
        <StatusBadge
          variant={confidenceVariant(analysis.confidence)}
          label={`confidence ${analysis.confidence}`}
        />
      </div>

      {/* Summary */}
      <p className="font-sans text-sm text-text leading-relaxed bg-void/60 border border-border rounded-panel px-4 py-3">
        {analysis.summary}
      </p>

      {/* Registration flags */}
      <div>
        <p className="section-heading mb-2">REGISTRATION FLAGS</p>
        {analysis.registrationFlags.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {analysis.registrationFlags.map((flag, idx) => (
              <RegistrationFlagChip key={idx} label={flag} />
            ))}
          </div>
        ) : (
          <p className="font-sans text-sm text-text-muted">No flags detected</p>
        )}
      </div>

      {/* Ownership context */}
      <div className="flex items-center gap-2">
        <svg
          className="w-4 h-4 text-scan shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
          />
        </svg>
        <span className="font-mono text-xs text-scan uppercase tracking-wider">Owner:</span>
        <span className="font-mono text-sm text-text">{analysis.ownershipContext}</span>
      </div>

      {/* SOC relevance */}
      <div className="flex items-start gap-2">
        <svg
          className="w-4 h-4 text-scan shrink-0 mt-0.5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
          />
        </svg>
        <span className="font-sans text-sm text-text">{analysis.socRelevance}</span>
      </div>

      {/* Timestamp */}
      <p className="font-mono text-xs text-text-muted">
        Analysed: {new Date(analysis.analysedAt).toLocaleString()}
      </p>
    </GlassPanel>
  );
}
