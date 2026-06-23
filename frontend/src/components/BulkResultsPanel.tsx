import type { BulkLookupResponse } from '@ipintel/shared';
import { GlassPanel } from './glass/GlassPanel.js';
import { StatusBadge } from './glass/StatusBadge.js';
import type { StatusVariant } from './glass/StatusBadge.js';

function getRiskVariant(abuseScore?: number): StatusVariant {
  if (abuseScore === undefined || abuseScore === null) return 'risk-low';
  if (abuseScore >= 75) return 'risk-high';
  if (abuseScore >= 25) return 'risk-medium';
  return 'risk-low';
}

interface BulkResultsPanelProps {
  results: BulkLookupResponse;
  onResultSelect: (ip: string) => void;
  onExport: (format: 'json' | 'csv') => void;
}

const EXPORT_BTN =
  'rounded-input border border-border bg-glass px-3 py-2 font-mono text-xs text-text-muted ' +
  'hover:text-text hover:border-scan/40 hover:bg-scan/5 ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-scan/50 transition-colors';

export function BulkResultsPanel({ results, onResultSelect, onExport }: BulkResultsPanelProps) {
  return (
    <GlassPanel accent="scan" className="p-6">
      {/* Summary + export row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
          <span className="text-text-muted">
            Total: <span className="text-text font-semibold">{results.summary.total}</span>
          </span>
          <span className="text-signal">✓ {results.summary.successful} ok</span>
          <span className="text-alert">✕ {results.summary.failed} failed</span>
          <span className="text-text-muted">{results.summary.processingTimeMs}ms</span>
        </div>
        <div className="flex gap-2">
          <button onClick={() => onExport('json')} className={EXPORT_BTN}>
            Export JSON
          </button>
          <button onClick={() => onExport('csv')} className={EXPORT_BTN}>
            Export CSV
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="font-mono text-[0.8rem] uppercase tracking-[0.1em] text-text-muted text-left py-2 pr-4 font-normal">IP</th>
              <th scope="col" className="font-mono text-[0.8rem] uppercase tracking-[0.1em] text-text-muted text-left py-2 pr-4 font-normal">Location</th>
              <th scope="col" className="font-mono text-[0.8rem] uppercase tracking-[0.1em] text-text-muted text-left py-2 pr-4 font-normal">Org</th>
              <th scope="col" className="font-mono text-[0.8rem] uppercase tracking-[0.1em] text-text-muted text-left py-2 pr-4 font-normal">Risk</th>
              <th scope="col" className="font-mono text-[0.8rem] uppercase tracking-[0.1em] text-text-muted text-left py-2 font-normal">Action</th>
            </tr>
          </thead>
          <tbody>
            {results.results.map((result, index) => (
              <tr
                key={`${result.ip}-${index}`}
                className="border-b border-border/40 hover:bg-glass/30 transition-colors"
              >
                <td className="py-3 pr-4 font-mono text-xs">
                  {result.success ? (
                    <span className="text-scan">✓ {result.ip}</span>
                  ) : (
                    <span className="text-alert">✕ {result.ip}</span>
                  )}
                </td>
                <td className="py-3 pr-4 font-mono text-xs text-text-muted">
                  {result.success && result.data?.location
                    ? [result.data.location.city, result.data.location.country]
                        .filter(Boolean)
                        .join(', ') || '—'
                    : '—'}
                </td>
                <td className="py-3 pr-4 font-mono text-xs text-text-muted">
                  <span className="truncate max-w-[200px] block">
                    {result.success && result.data?.org ? result.data.org : '—'}
                  </span>
                </td>
                <td className="py-3 pr-4">
                  {result.success ? (
                    <StatusBadge variant={getRiskVariant(result.data?.threat?.abuseScore)} />
                  ) : (
                    <span className="font-mono text-xs text-alert">
                      ✕ {result.error || 'error'}
                    </span>
                  )}
                </td>
                <td className="py-3">
                  {result.success && (
                    <button
                      onClick={() => onResultSelect(result.ip)}
                      className="font-mono text-xs text-scan hover:text-signal underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/50 rounded transition-colors"
                    >
                      View Details
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </GlassPanel>
  );
}
