import type { LLMAnalysis } from '@ipintel/shared';
import { AISection, AISurface } from './AISection.js';
import { getSeverityStyle } from './styles.js';

interface AnalysisSummaryProps {
  analysis: LLMAnalysis;
}

/**
 * AnalysisSummary — the narrative cluster (sections 2-6):
 * Executive Summary, Summary, Technical Details, Risk Assessment, AI Reasoning.
 * All prose sits on quiet glass sub-surfaces above the receded background.
 */
export function AnalysisSummary({ analysis }: AnalysisSummaryProps) {
  return (
    <>
      {analysis.executiveSummary && (
        <div
          className={`mb-6 rounded-panel border-l-4 p-4 backdrop-blur-sm ${getSeverityStyle(analysis.severityLevel)}`}
        >
          <div className="mb-2 flex items-center">
            <svg className="mr-2 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span className="font-mono text-xs font-semibold uppercase tracking-[0.06em]">
              Executive Summary
            </span>
            {analysis.severityLevel && (
              <span
                className={`ml-2 rounded px-2 py-0.5 font-mono text-xs font-bold uppercase ${getSeverityStyle(analysis.severityLevel)}`}
              >
                {analysis.severityLevel}
              </span>
            )}
          </div>
          <p className="text-base font-medium">{analysis.executiveSummary}</p>
        </div>
      )}

      <AISection title="Summary">
        <AISurface>
          <p className="leading-relaxed text-text">{analysis.summary}</p>
        </AISurface>
      </AISection>

      {analysis.technicalDetails && (
        <AISection title="Technical Details">
          <AISurface className="font-mono text-sm">
            <p className="leading-relaxed text-text">{analysis.technicalDetails}</p>
          </AISurface>
        </AISection>
      )}

      <AISection title="Risk Assessment">
        <AISurface>
          <p className="text-sm leading-relaxed text-text">{analysis.riskAssessment}</p>
        </AISurface>
      </AISection>

      {analysis.reasoning && (
        <AISection
          title="AI Reasoning"
          icon={
            <svg className="mr-1.5 h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
              />
            </svg>
          }
        >
          <AISurface>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-text">
              {analysis.reasoning}
            </p>
          </AISurface>
        </AISection>
      )}
    </>
  );
}
