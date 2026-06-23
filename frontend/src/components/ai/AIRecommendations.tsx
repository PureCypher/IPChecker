import { AISection, AISurface } from './AISection.js';

interface AIRecommendationsProps {
  recommendations: string[];
  verdict?: string;
}

/**
 * AIRecommendations — Security Recommendations (section 16). Numbered glass rows;
 * the first item is tinted alert when the verdict is BLOCK to draw the eye.
 */
export function AIRecommendations({ recommendations, verdict }: AIRecommendationsProps) {
  return (
    <AISection title="Security Recommendations">
      <div className="space-y-2">
        {recommendations.map((rec, index) => (
          <AISurface key={index} className="flex items-start gap-3">
            <div
              className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                index === 0 && verdict === 'BLOCK'
                  ? 'bg-alert/30 text-alert'
                  : 'bg-scan/20 text-scan'
              }`}
            >
              {index + 1}
            </div>
            <p className="text-sm text-text">{rec}</p>
          </AISurface>
        ))}
      </div>
    </AISection>
  );
}
