/**
 * compare-utils — pure helpers for the Compare feature.
 *
 * All color tokens are Elevated Cyber-Glass system tokens; no raw palette colors
 * or dark-* tokens appear here (design spec §2/§4).
 */

/**
 * Returns true if all non-null values in the array are identical.
 */
export function valuesMatch(
  values: (string | number | boolean | null | undefined)[],
): boolean {
  const defined = values.filter((v) => v !== null && v !== undefined);
  if (defined.length <= 1) return true;
  return defined.every((v) => String(v) === String(defined[0]));
}

/**
 * Cell background class based on whether values match across IPs.
 * diverge → scan-cyan tint (bg-scan/10) — difference is data, not error (spec §6)
 * match   → no tint        (neutral)
 */
export function diffBg(
  allValues: (string | number | boolean | null | undefined)[],
): string {
  if (allValues.every((v) => v === null || v === undefined)) return '';
  return valuesMatch(allValues) ? '' : 'bg-scan/10';
}

/**
 * Returns a risk-level text color class using glass system tokens.
 * Color is never the only signal — callers pair this with uppercase text labels.
 */
export function riskColor(level?: 'low' | 'medium' | 'high'): string {
  switch (level) {
    case 'high':
      return 'text-alert font-semibold';
    case 'medium':
      return 'text-amber font-semibold';
    case 'low':
      return 'text-signal';
    default:
      return 'text-text-muted';
  }
}

/**
 * Returns a colored class for abuse score (0-100 scale).
 * ≥75 → alert, ≥40 → amber, <40 → signal.
 */
export function abuseScoreColor(score?: number | null): string {
  if (score === undefined || score === null) return 'text-text-muted';
  if (score >= 75) return 'text-alert font-semibold';
  if (score >= 40) return 'text-amber font-semibold';
  return 'text-signal';
}

/**
 * Flag cell text class.
 * active (flagged) → alert + semibold  (risk signal)
 * inactive (safe)  → text-muted        (no concern)
 *
 * Color is paired with Yes/No text in the table cells for accessibility.
 */
export function flagColor(value?: boolean | null): string {
  if (value === undefined || value === null) return 'text-text-muted';
  return value ? 'text-alert font-semibold' : 'text-text-muted';
}
