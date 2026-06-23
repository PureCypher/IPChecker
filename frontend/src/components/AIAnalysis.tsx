/**
 * Public entry for the AI threat-analysis panel.
 *
 * The implementation was split into focused subcomponents under `./ai/` (spec §7
 * oversized-component refactor). This file preserves the original named export and
 * import path (`./AIAnalysis.js`) so consumers like ResultsSection need no changes.
 */
export { AIAnalysis } from './ai/AIAnalysis.js';
export type { AIAnalysisProps } from './ai/AIAnalysis.js';
