import type { LLMAnalysis } from '@ipintel/shared';
import { AISection } from './AISection.js';
import { getIndicatorIcon, getIndicatorSeverityStyle } from './styles.js';

interface AIIndicatorsProps {
  indicatorDetails?: LLMAnalysis['indicatorDetails'];
  threatIndicators: LLMAnalysis['threatIndicators'];
}

/**
 * AIIndicators — Threat Indicators (section 15). Prefers the severity-colored
 * {@link indicatorDetails} chips; falls back to the plain {@link threatIndicators}
 * string list. Renders nothing when both are empty.
 */
export function AIIndicators({ indicatorDetails, threatIndicators }: AIIndicatorsProps) {
  const hasDetails = indicatorDetails && indicatorDetails.length > 0;
  if (!hasDetails && threatIndicators.length === 0) return null;

  const count = indicatorDetails?.length ?? threatIndicators.length;

  return (
    <AISection title={`Threat Indicators (${count})`}>
      <div className="flex flex-wrap gap-2">
        {hasDetails
          ? indicatorDetails!.map((detail, index) => (
              <span
                key={index}
                className={`inline-flex items-center rounded-pill border px-3 py-1.5 font-mono text-xs font-medium ${getIndicatorSeverityStyle(detail.severity)}`}
                title={`Category: ${detail.category} | Severity: ${detail.severity}`}
              >
                {getIndicatorIcon(detail.severity)}
                {detail.indicator}
              </span>
            ))
          : threatIndicators.map((indicator, index) => (
              <span
                key={index}
                className="inline-flex items-center rounded-pill border border-alert/30 bg-alert/10 px-3 py-1 font-mono text-xs font-medium text-alert"
              >
                <svg className="mr-1 h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
                {indicator}
              </span>
            ))}
      </div>
    </AISection>
  );
}
