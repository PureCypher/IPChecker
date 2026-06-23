/**
 * chartTheme — single source of truth for recharts + Leaflet inline colors,
 * matching the Elevated Cyber-Glass palette (design spec §2). SVG/canvas
 * contexts (recharts fills, Leaflet markers) need concrete color strings, so
 * the CSS custom-property tokens are mirrored here as hex.
 *
 * Keep in sync with frontend/src/styles/index.css `:root`.
 */
export const chartTheme = {
  /* Palette (spec §2) */
  signal: '#00ff88', // clean / primary series
  scan: '#00d4ff', // data / scanning / links
  alert: '#ff3b5c', // malicious / high
  amber: '#ffb648', // suspicious / medium / stale
  text: '#e8edf4',
  textMuted: '#8a93a6',
  void: '#07070b',

  /* Chart chrome */
  grid: 'rgba(40, 46, 64, 0.4)', // --border at low alpha
  axis: '#8a93a6', // muted tick labels
  track: '#282e40', // gauge/empty-slice track (--border)
  tooltipBg: '#121622', // --glass-rgb
  tooltipBorder: '#282e40',
} as const;

/** Threat-level → palette color (high/medium/low/unknown). */
export const threatColor: Record<'high' | 'medium' | 'low' | 'unknown', string> = {
  high: chartTheme.alert,
  medium: chartTheme.amber,
  low: chartTheme.signal,
  unknown: chartTheme.textMuted,
};
