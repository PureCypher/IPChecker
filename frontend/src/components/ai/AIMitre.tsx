import type { LLMAnalysis } from '@ipintel/shared';
import { AISection } from './AISection.js';

interface AIMitreProps {
  mitreMapping?: LLMAnalysis['mitreMapping'];
  mitreAttackTechniques?: LLMAnalysis['mitreAttackTechniques'];
}

const ShieldIcon = () => (
  <svg className="mr-1.5 h-4 w-4 text-alert" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
    />
  </svg>
);

/**
 * AIMitre — MITRE ATT&CK cluster (sections 13-14):
 * the confidence-scored mapping list and the technique pill links. Each
 * technique links out to attack.mitre.org with a visible focus ring.
 */
export function AIMitre({ mitreMapping, mitreAttackTechniques }: AIMitreProps) {
  return (
    <>
      {mitreMapping && mitreMapping.length > 0 && (
        <AISection title={`MITRE ATT&CK Mapping (${mitreMapping.length})`} icon={<ShieldIcon />}>
          <div className="space-y-2">
            {mitreMapping.map(
              (mapping, idx) =>
                mapping.technique && (
                  <div
                    key={idx}
                    className="rounded-panel border border-scan/30 bg-scan/10 p-3 backdrop-blur-sm"
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <a
                        href={`https://attack.mitre.org/techniques/${mapping.technique.split(' ')[0]}/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-sm text-sm font-medium text-scan hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
                      >
                        {mapping.technique}
                      </a>
                      {mapping.confidence !== undefined && (
                        <span className="font-mono text-xs text-scan/75">
                          {mapping.confidence}% confidence
                        </span>
                      )}
                    </div>
                    {mapping.tactic && (
                      <div className="text-xs text-text-muted">Tactic: {mapping.tactic}</div>
                    )}
                    {mapping.evidence && mapping.evidence.length > 0 && (
                      <div className="mt-1 text-xs text-text-muted">
                        Evidence: {mapping.evidence.join(', ')}
                      </div>
                    )}
                  </div>
                )
            )}
          </div>
        </AISection>
      )}

      {mitreAttackTechniques && mitreAttackTechniques.length > 0 && (
        <AISection
          title={`MITRE ATT&CK Techniques (${mitreAttackTechniques.length})`}
          icon={<ShieldIcon />}
        >
          <div className="flex flex-wrap gap-2">
            {mitreAttackTechniques.map((technique, index) => (
              <a
                key={index}
                href={`https://attack.mitre.org/techniques/${technique.split(' ')[0]}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-pill border border-scan/30 bg-scan/15 px-3 py-1.5 font-mono text-xs font-medium text-scan transition-colors hover:border-scan/50 hover:bg-scan/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
              >
                <svg className="mr-1.5 h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M12.316 3.051a1 1 0 01.633 1.265l-4 12a1 1 0 11-1.898-.632l4-12a1 1 0 011.265-.633zM5.707 6.293a1 1 0 010 1.414L3.414 10l2.293 2.293a1 1 0 11-1.414 1.414l-3-3a1 1 0 010-1.414l3-3a1 1 0 011.414 0zm8.586 0a1 1 0 011.414 0l3 3a1 1 0 010 1.414l-3 3a1 1 0 11-1.414-1.414L16.586 10l-2.293-2.293a1 1 0 010-1.414z"
                    clipRule="evenodd"
                  />
                </svg>
                {technique}
              </a>
            ))}
          </div>
        </AISection>
      )}
    </>
  );
}
