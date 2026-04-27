import type { GeofenceVerdict } from '@ipintel/shared';

interface Props {
  verdict: GeofenceVerdict | null;
  isStreaming: boolean;
}

export function VerdictBanner({ verdict, isStreaming }: Props): JSX.Element | null {
  if (!verdict && !isStreaming) return null;
  if (!verdict) {
    return (
      <div className="rounded border border-dark-border bg-dark-surface/50 px-4 py-3 text-sm text-dark-text-muted">
        Running geofence check…
      </div>
    );
  }
  const styles =
    verdict.verdict === 'geofenced'
      ? 'border-orange-500 bg-orange-500/10 text-orange-300'
      : verdict.verdict === 'not_geofenced'
        ? 'border-green-500 bg-green-500/10 text-green-300'
        : 'border-gray-500 bg-gray-500/10 text-gray-300';
  const label =
    verdict.verdict === 'geofenced'
      ? 'Geofenced'
      : verdict.verdict === 'not_geofenced'
        ? 'Not geofenced'
        : 'Inconclusive';
  return (
    <div className={`rounded border px-4 py-3 text-sm ${styles}`}>
      <div className="font-semibold">{label}</div>
      <div className="text-xs opacity-90 mt-1">{verdict.reason}</div>
    </div>
  );
}
