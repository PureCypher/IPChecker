import type { ReverseDnsSummary } from '@ipintel/shared';
import { MetricTile } from '../glass/MetricTile.js';

interface SummaryGridProps {
  summary: ReverseDnsSummary;
}

export function SummaryGrid({ summary }: SummaryGridProps) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 mb-6">
      <MetricTile label="Total" value={summary.total.toLocaleString()} />
      <MetricTile label="Resolved" value={summary.resolved.toLocaleString()} accent="signal" />
      <MetricTile label="No Record" value={summary.noRecord.toLocaleString()} />
      <MetricTile label="Timed Out" value={summary.timedOut.toLocaleString()} accent="amber" />
      <MetricTile label="Errored" value={summary.errored.toLocaleString()} accent="alert" />
      <MetricTile label="Cached" value={summary.cached.toLocaleString()} accent="scan" />
    </div>
  );
}
