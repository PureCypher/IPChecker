import type { ThreatIndicatorDetail } from '@ipintel/shared';

/**
 * Shared style + glyph helpers for the AIAnalysis cluster.
 *
 * All color comes from Cyber-Glass tokens (signal / scan / amber / alert) — never
 * raw hex. Color is decorative emphasis only; every caller pairs it with text or
 * iconography so the UI stays colorblind-safe (spec §7).
 */

/** Confidence text color: >=80 signal, >=60 amber, else alert. */
export function getConfidenceColor(confidence: number): string {
  if (confidence >= 80) return 'text-signal';
  if (confidence >= 60) return 'text-amber';
  return 'text-alert';
}

/** Confidence pill background tint, paired with {@link getConfidenceColor}. */
export function getConfidenceBg(confidence: number): string {
  if (confidence >= 80) return 'bg-signal/20';
  if (confidence >= 60) return 'bg-amber/20';
  return 'bg-alert/20';
}

/** Verdict badge styling: BLOCK→alert, INVESTIGATE/MONITOR→amber, ALLOW→signal. */
export function getVerdictStyle(verdict?: string): string {
  switch (verdict) {
    case 'BLOCK':
      return 'bg-alert/20 text-alert border-alert/50';
    case 'INVESTIGATE':
    case 'MONITOR':
      return 'bg-amber/20 text-amber border-amber/50';
    case 'ALLOW':
      return 'bg-signal/20 text-signal border-signal/50';
    default:
      return 'bg-glass/20 text-text-muted border-border';
  }
}

/** Severity chip / border styling across the panel. */
export function getSeverityStyle(severity?: string): string {
  switch (severity) {
    case 'critical':
      return 'bg-alert/30 text-alert border-alert';
    case 'high':
      return 'bg-amber/30 text-amber border-amber';
    case 'medium':
      return 'bg-amber/20 text-amber border-amber/60';
    case 'low':
      return 'bg-scan/30 text-scan border-scan';
    case 'safe':
      return 'bg-signal/30 text-signal border-signal';
    default:
      return 'bg-glass/30 text-text-muted border-border';
  }
}

/** Threat-indicator chip styling by detail severity. */
export function getIndicatorSeverityStyle(
  severity: ThreatIndicatorDetail['severity']
): string {
  switch (severity) {
    case 'critical':
      return 'bg-alert/20 text-alert border-alert/40';
    case 'high':
      return 'bg-amber/20 text-amber border-amber/40';
    case 'medium':
      return 'bg-amber/15 text-amber border-amber/30';
    case 'low':
      return 'bg-scan/20 text-scan border-scan/40';
    case 'info':
    default:
      return 'bg-glass/20 text-text-muted border-border';
  }
}

/** Leading glyph for a threat-indicator chip, chosen by severity. */
export function getIndicatorIcon(severity: ThreatIndicatorDetail['severity']) {
  if (severity === 'critical' || severity === 'high') {
    return (
      <svg className="mr-1.5 h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
        <path
          fillRule="evenodd"
          d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  if (severity === 'medium') {
    return (
      <svg className="mr-1.5 h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
        <path
          fillRule="evenodd"
          d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  return (
    <svg className="mr-1.5 h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
      <path
        fillRule="evenodd"
        d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
        clipRule="evenodd"
      />
    </svg>
  );
}
