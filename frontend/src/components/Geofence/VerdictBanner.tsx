import type { GeofenceVerdict } from '@ipintel/shared';
import { GlassPanel } from '../glass/GlassPanel.js';
import { StatusBadge } from '../glass/StatusBadge.js';

interface Props {
  verdict: GeofenceVerdict | null;
  isStreaming: boolean;
}

export function VerdictBanner({ verdict, isStreaming }: Props): JSX.Element | null {
  if (!verdict && !isStreaming) return null;

  if (!verdict) {
    return (
      <GlassPanel accent="scan" className="flex items-center gap-3 px-4 py-3">
        <svg
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-scan animate-pulse"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v4l3 3" strokeLinecap="round" />
        </svg>
        <span className="font-mono text-sm text-scan">Running geofence check…</span>
        <StatusBadge variant="cache" label="checking" className="ml-auto" />
      </GlassPanel>
    );
  }

  const isGeofenced = verdict.verdict === 'geofenced';
  const isClean = verdict.verdict === 'not_geofenced';

  const accent = isGeofenced ? 'alert' : isClean ? 'signal' : 'amber';
  const badgeVariant = isGeofenced ? 'risk-high' : isClean ? 'risk-low' : 'stale';
  const label = isGeofenced ? 'Geofenced' : isClean ? 'Not geofenced' : 'Inconclusive';
  const textColor = isGeofenced ? 'text-alert' : isClean ? 'text-signal' : 'text-amber';

  const icon = isGeofenced ? (
    <svg
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-alert"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
      />
    </svg>
  ) : isClean ? (
    <svg
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-signal"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  ) : (
    <svg
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-amber"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z"
      />
    </svg>
  );

  return (
    <GlassPanel accent={accent} className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className={`font-display text-sm font-semibold ${textColor}`}>{label}</div>
        <div className="mt-0.5 font-sans text-xs text-text-muted">{verdict.reason}</div>
      </div>
      <StatusBadge variant={badgeVariant} className="mt-0.5 shrink-0" />
    </GlassPanel>
  );
}
