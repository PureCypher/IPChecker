import type { LLMAnalysis } from '@ipintel/shared';
import { AnalysisHeader } from './AnalysisHeader.js';
import { AnalysisSummary } from './AnalysisSummary.js';
import { AIThreatContext } from './AIThreatContext.js';
import { AIMitre } from './AIMitre.js';
import { AIIndicators } from './AIIndicators.js';
import { AIRecommendations } from './AIRecommendations.js';
import { AnalysisFooter } from './AnalysisFooter.js';

export interface AIAnalysisProps {
  analysis: LLMAnalysis;
}

/**
 * AIAnalysis — the AI threat-assessment panel (spec §6 lookup screen, §5 C1).
 *
 * Pure presentational orchestrator: composes the focused subcomponents in the
 * frozen top-to-bottom order. Returns an unwrapped `<div>` — the glass surface is
 * supplied by the consuming `ResultsSection` GlassPanel, so the markup boundary is
 * unchanged from the pre-split single file.
 */
export function AIAnalysis({ analysis }: AIAnalysisProps) {
  return (
    <div>
      <AnalysisHeader
        verdict={analysis.verdict}
        confidence={analysis.confidence}
        modelUsed={analysis.modelUsed}
      />
      <AnalysisSummary analysis={analysis} />
      <AIThreatContext analysis={analysis} />
      <AIMitre
        mitreMapping={analysis.mitreMapping}
        mitreAttackTechniques={analysis.mitreAttackTechniques}
      />
      <AIIndicators
        indicatorDetails={analysis.indicatorDetails}
        threatIndicators={analysis.threatIndicators}
      />
      <AIRecommendations
        recommendations={analysis.recommendations}
        verdict={analysis.verdict}
      />
      <AnalysisFooter
        analysisTimestamp={analysis.analysisTimestamp}
        severityLevel={analysis.severityLevel}
      />
    </div>
  );
}
