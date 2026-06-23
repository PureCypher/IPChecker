import { getSeverityStyle } from './styles.js';

interface AnalysisFooterProps {
  analysisTimestamp: string;
  severityLevel?: string;
}

/**
 * AnalysisFooter — generation timestamp + optional severity chip (section 17).
 */
export function AnalysisFooter({ analysisTimestamp, severityLevel }: AnalysisFooterProps) {
  return (
    <div className="mt-4 flex items-center justify-between border-t border-border pt-4 font-mono text-xs text-text-muted">
      <span>Analysis generated: {new Date(analysisTimestamp).toLocaleString()}</span>
      {severityLevel && (
        <span className={`rounded px-2 py-0.5 text-xs ${getSeverityStyle(severityLevel)}`}>
          Severity: {severityLevel.toUpperCase()}
        </span>
      )}
    </div>
  );
}
