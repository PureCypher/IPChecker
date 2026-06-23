import { useState } from 'react';
import type { ReverseDnsResult } from '@ipintel/shared';
import { GlassPanel } from '../glass/GlassPanel.js';
import { ReverseDnsExport } from './ReverseDnsExport.js';

type FilterMode = 'all' | 'resolved' | 'failed';

// ─── Status helpers ──────────────────────────────────────────────────────────

function statusColorClass(status: ReverseDnsResult['status']): string {
  switch (status) {
    case 'resolved':
      return 'text-signal';
    case 'no_record':
      return 'text-text-muted';
    case 'timeout':
      return 'text-amber';
    case 'error':
      return 'text-alert';
    default:
      return 'text-text-muted';
  }
}

function statusGlyph(status: ReverseDnsResult['status']): string {
  switch (status) {
    case 'resolved':
      return '✓';
    case 'no_record':
      return '—';
    case 'timeout':
      return '⏱';
    case 'error':
      return '✕';
    default:
      return '?';
  }
}

function statusLabel(status: ReverseDnsResult['status']): string {
  switch (status) {
    case 'resolved':
      return 'Resolved';
    case 'no_record':
      return 'No Record';
    case 'timeout':
      return 'Timed Out';
    case 'error':
      return 'Error';
    default:
      return status;
  }
}

// ─── ResultRow ───────────────────────────────────────────────────────────────

interface ResultRowProps {
  result: ReverseDnsResult;
}

function ResultRow({ result }: ResultRowProps) {
  const colorClass = statusColorClass(result.status);
  const glyph = statusGlyph(result.status);

  return (
    <tr className="border-b border-border/40 hover:bg-glass/50 transition-colors">
      {/* IP */}
      <td className="px-4 py-2 font-mono text-sm text-text whitespace-nowrap">
        {result.ip}
      </td>

      {/* Hostname */}
      <td className="px-4 py-2 font-mono text-sm text-scan max-w-xs truncate">
        {result.primaryHostname ?? <span className="text-text-muted italic">—</span>}
      </td>

      {/* FCrDNS — icon + text so color is not the only signal */}
      <td className="px-4 py-2 text-center font-mono text-xs whitespace-nowrap">
        {result.forwardConfirmed ? (
          <span className="text-signal" title="Forward-confirmed">✓ Yes</span>
        ) : (
          <span className="text-text-muted" title="Not forward-confirmed">✕ No</span>
        )}
      </td>

      {/* Status — glyph + text */}
      <td className={`px-4 py-2 text-sm font-mono whitespace-nowrap ${colorClass}`}>
        <span aria-hidden="true" className="mr-1">{glyph}</span>
        {statusLabel(result.status)}
      </td>

      {/* Response Time */}
      <td className="px-4 py-2 font-mono text-sm text-text-muted text-right whitespace-nowrap">
        {result.responseTimeMs.toLocaleString()} ms
      </td>

      {/* Cached */}
      <td className="px-4 py-2 text-center">
        {result.cached ? (
          <span className="inline-block px-2 py-0.5 rounded-pill text-xs font-mono font-medium bg-scan/10 text-scan border border-scan/30">
            Cached
          </span>
        ) : (
          <span className="text-text-muted font-mono text-xs">—</span>
        )}
      </td>
    </tr>
  );
}

// ─── Filter pill toggle ──────────────────────────────────────────────────────

interface FilterPillProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function FilterPill({ active, onClick, children }: FilterPillProps) {
  return (
    <button
      onClick={onClick}
      className={[
        'px-3 py-1.5 rounded-pill text-xs font-mono font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-1 focus-visible:ring-offset-void',
        active
          ? 'bg-signal/10 text-signal border border-signal/30'
          : 'text-text-muted border border-border hover:text-text hover:border-border/60',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

// ─── ResultsTable ─────────────────────────────────────────────────────────────

interface ResultsTableProps {
  results: ReverseDnsResult[];
}

export function ResultsTable({ results }: ResultsTableProps) {
  const [filter, setFilter] = useState<FilterMode>('all');

  const filteredResults = results.filter((r) => {
    if (filter === 'resolved') return r.status === 'resolved';
    if (filter === 'failed') return r.status === 'timeout' || r.status === 'error';
    return true;
  });

  return (
    <GlassPanel className="overflow-x-auto overflow-hidden">
      {/* Table header row */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/40">
        <div className="flex items-center space-x-2">
          <FilterPill active={filter === 'all'} onClick={() => setFilter('all')}>
            All ({results.length.toLocaleString()})
          </FilterPill>
          <FilterPill active={filter === 'resolved'} onClick={() => setFilter('resolved')}>
            Resolved
          </FilterPill>
          <FilterPill active={filter === 'failed'} onClick={() => setFilter('failed')}>
            Failed
          </FilterPill>
        </div>
        <ReverseDnsExport results={filteredResults} />
      </div>

      {/* Scrollable table */}
      <div className="overflow-auto max-h-[600px]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-void border-b border-border/40 z-10">
            <tr>
              {(['IP', 'Hostname', 'FCrDNS', 'Status', 'Time', 'Cached'] as const).map(
                (col, idx) => (
                  <th
                    key={col}
                    scope="col"
                    className={[
                      'px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-text-muted',
                      idx === 4 ? 'text-right' : idx === 2 || idx === 5 ? 'text-center' : 'text-left',
                    ].join(' ')}
                  >
                    {col}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {filteredResults.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-text-muted font-mono text-sm">
                  No results match the current filter.
                </td>
              </tr>
            ) : (
              filteredResults.map((r) => <ResultRow key={r.ip} result={r} />)
            )}
          </tbody>
        </table>
      </div>
    </GlassPanel>
  );
}
