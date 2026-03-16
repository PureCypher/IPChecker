import { useState, useCallback } from 'react';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';
import { useReverseDnsLookup } from '../../hooks/useReverseDnsLookup';
import { ReverseDnsExport } from './ReverseDnsExport';
import { CsvDropZone } from './CsvDropZone';

const IP_LIMIT = 10_000;

type FilterMode = 'all' | 'resolved' | 'failed';

// ─── Helper: StatCard ────────────────────────────────────────────────────────

interface StatCardProps {
  label: string;
  value: number;
  colorClass: string;
}

function StatCard({ label, value, colorClass }: StatCardProps) {
  return (
    <div className="bg-dark-surface border border-dark-border rounded-lg p-4 flex flex-col items-center">
      <span className={`text-2xl font-bold ${colorClass}`}>{value.toLocaleString()}</span>
      <span className="text-xs text-dark-text-muted mt-1">{label}</span>
    </div>
  );
}

// ─── Helper: ResultRow ───────────────────────────────────────────────────────

interface ResultRowProps {
  result: ReverseDnsResult;
}

function statusColor(status: ReverseDnsResult['status']): string {
  switch (status) {
    case 'resolved':
      return 'text-dark-accent-green';
    case 'no_record':
      return 'text-yellow-400';
    case 'timeout':
      return 'text-orange-400';
    case 'error':
      return 'text-red-400';
    default:
      return 'text-dark-text-muted';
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

function ResultRow({ result }: ResultRowProps) {
  return (
    <tr className="border-b border-dark-border hover:bg-dark-surface/50 transition-colors">
      {/* IP */}
      <td className="px-4 py-2 font-mono text-sm text-dark-text-primary whitespace-nowrap">
        {result.ip}
      </td>

      {/* Hostname */}
      <td className="px-4 py-2 font-mono text-sm text-dark-text-secondary max-w-xs truncate">
        {result.primaryHostname ?? <span className="text-dark-text-muted italic">—</span>}
      </td>

      {/* FCrDNS */}
      <td className="px-4 py-2 text-center">
        {result.forwardConfirmed ? (
          <svg
            className="w-4 h-4 text-dark-accent-green inline-block"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        ) : (
          <svg
            className="w-4 h-4 text-red-400 inline-block"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        )}
      </td>

      {/* Status */}
      <td className={`px-4 py-2 text-sm font-medium whitespace-nowrap ${statusColor(result.status)}`}>
        {statusLabel(result.status)}
      </td>

      {/* Response Time */}
      <td className="px-4 py-2 text-sm text-dark-text-muted text-right whitespace-nowrap">
        {result.responseTimeMs.toLocaleString()} ms
      </td>

      {/* Cached */}
      <td className="px-4 py-2 text-center">
        {result.cached ? (
          <span className="inline-block px-2 py-0.5 rounded text-xs font-medium bg-blue-900/40 text-dark-accent-blue border border-blue-800/40">
            Cached
          </span>
        ) : (
          <span className="text-dark-text-muted text-xs">—</span>
        )}
      </td>
    </tr>
  );
}

// ─── SummaryGrid ─────────────────────────────────────────────────────────────

interface SummaryGridProps {
  summary: ReverseDnsSummary;
}

function SummaryGrid({ summary }: SummaryGridProps) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 mb-6">
      <StatCard label="Total" value={summary.total} colorClass="text-dark-text-primary" />
      <StatCard label="Resolved" value={summary.resolved} colorClass="text-dark-accent-green" />
      <StatCard label="No Record" value={summary.noRecord} colorClass="text-yellow-400" />
      <StatCard label="Timed Out" value={summary.timedOut} colorClass="text-orange-400" />
      <StatCard label="Errored" value={summary.errored} colorClass="text-red-400" />
      <StatCard label="Cached" value={summary.cached} colorClass="text-dark-accent-blue" />
    </div>
  );
}

// ─── ResultsTable ─────────────────────────────────────────────────────────────

interface ResultsTableProps {
  results: ReverseDnsResult[];
}

function ResultsTable({ results }: ResultsTableProps) {
  const [filter, setFilter] = useState<FilterMode>('all');

  const filteredResults = results.filter((r) => {
    if (filter === 'resolved') return r.status === 'resolved';
    if (filter === 'failed') return r.status === 'timeout' || r.status === 'error';
    return true;
  });

  const filterButtonClass = (mode: FilterMode) =>
    `px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
      filter === mode
        ? 'bg-dark-accent-blue/20 text-dark-accent-blue border border-dark-accent-blue/40'
        : 'text-dark-text-muted border border-dark-border hover:text-dark-text-secondary hover:border-dark-border/80'
    }`;

  return (
    <div className="bg-dark-surface border border-dark-border rounded-lg overflow-hidden">
      {/* Table header row */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-dark-border">
        <div className="flex items-center space-x-2">
          <button className={filterButtonClass('all')} onClick={() => setFilter('all')}>
            All ({results.length.toLocaleString()})
          </button>
          <button className={filterButtonClass('resolved')} onClick={() => setFilter('resolved')}>
            Resolved
          </button>
          <button className={filterButtonClass('failed')} onClick={() => setFilter('failed')}>
            Failed
          </button>
        </div>
        <ReverseDnsExport results={filteredResults} />
      </div>

      {/* Scrollable table */}
      <div className="overflow-auto max-h-[600px]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-dark-bg border-b border-dark-border z-10">
            <tr>
              <th className="px-4 py-2 text-left text-xs font-semibold text-dark-text-muted uppercase tracking-wider">
                IP
              </th>
              <th className="px-4 py-2 text-left text-xs font-semibold text-dark-text-muted uppercase tracking-wider">
                Hostname
              </th>
              <th className="px-4 py-2 text-center text-xs font-semibold text-dark-text-muted uppercase tracking-wider">
                FCrDNS
              </th>
              <th className="px-4 py-2 text-left text-xs font-semibold text-dark-text-muted uppercase tracking-wider">
                Status
              </th>
              <th className="px-4 py-2 text-right text-xs font-semibold text-dark-text-muted uppercase tracking-wider">
                Time
              </th>
              <th className="px-4 py-2 text-center text-xs font-semibold text-dark-text-muted uppercase tracking-wider">
                Cached
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredResults.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-dark-text-muted">
                  No results match the current filter.
                </td>
              </tr>
            ) : (
              filteredResults.map((r) => <ResultRow key={r.ip} result={r} />)
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── ReverseDnsPanel (main export) ───────────────────────────────────────────

export function ReverseDnsPanel() {
  const [inputText, setInputText] = useState('');
  const { state, results, summary, progress, errorMessage, resolve, cancel, reset } =
    useReverseDnsLookup();

  const parsedIps = inputText
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const uniqueIps = [...new Set(parsedIps)];
  const isOverLimit = uniqueIps.length > IP_LIMIT;
  const isResolving = state === 'resolving';

  const handleResolve = () => {
    if (uniqueIps.length === 0 || isResolving || isOverLimit) return;
    resolve(uniqueIps);
  };

  const handleClear = () => {
    setInputText('');
    reset();
  };

  const canResolve = uniqueIps.length > 0 && !isResolving && !isOverLimit;

  const handleFileIpsExtracted = useCallback(
    (ips: string[], _fileName: string, _count: number) => {
      const ipText = ips.join('\n');
      setInputText((prev) => (prev.trim().length > 0 ? `${prev}\n${ipText}` : ipText));
    },
    []
  );

  return (
    <div className="space-y-6">
      {/* Page heading */}
      <div>
        <h2 className="text-xl font-semibold text-dark-text-primary">Reverse DNS Lookup</h2>
        <p className="text-sm text-dark-text-muted mt-1">
          Batch reverse DNS resolution with forward-confirmed reverse DNS (FCrDNS) validation.
        </p>
      </div>

      {/* File upload */}
      <CsvDropZone onIpsExtracted={handleFileIpsExtracted} disabled={isResolving} />

      {/* Input section */}
      <div className="bg-dark-surface border border-dark-border rounded-lg p-4 space-y-3">
        <label className="block text-sm font-medium text-dark-text-secondary">
          IP Addresses
        </label>
        <textarea
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Paste IPs separated by newlines or commas&#10;e.g. 1.1.1.1, 8.8.8.8&#10;     192.168.1.1"
          rows={6}
          disabled={isResolving}
          className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-sm font-mono text-dark-text-primary placeholder-dark-text-muted focus:outline-none focus:border-dark-accent-blue/60 disabled:opacity-50 disabled:cursor-not-allowed resize-y"
        />

        {/* Parse metadata */}
        {inputText.trim().length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-dark-text-muted">
            <span>
              Parsed: <span className="text-dark-text-secondary font-medium">{parsedIps.length.toLocaleString()}</span>
            </span>
            {uniqueIps.length !== parsedIps.length && (
              <span>
                Unique:{' '}
                <span className="text-dark-text-secondary font-medium">{uniqueIps.length.toLocaleString()}</span>
              </span>
            )}
            {isOverLimit && (
              <span className="text-red-400 font-medium">
                Limit exceeded — maximum {IP_LIMIT.toLocaleString()} unique IPs per request.
              </span>
            )}
          </div>
        )}

        {/* Action buttons */}
        <div className="flex items-center space-x-3">
          {isResolving ? (
            <button
              onClick={cancel}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-red-900/30 text-red-400 border border-red-800/50 hover:bg-red-900/50 transition-colors"
            >
              Cancel
            </button>
          ) : (
            <button
              onClick={handleResolve}
              disabled={!canResolve}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-dark-accent-blue/20 text-dark-accent-blue border border-dark-accent-blue/40 hover:bg-dark-accent-blue/30 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Resolve
            </button>
          )}

          {(inputText.trim().length > 0 || results.length > 0) && !isResolving && (
            <button
              onClick={handleClear}
              className="px-4 py-2 rounded-lg text-sm font-medium text-dark-text-muted border border-dark-border hover:text-dark-text-secondary hover:border-dark-border/80 transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {isResolving && progress.total > 0 && (
        <div className="bg-dark-surface border border-dark-border rounded-lg p-4 space-y-2">
          <div className="flex justify-between text-xs text-dark-text-muted">
            <span>Resolving…</span>
            <span>
              {progress.completed.toLocaleString()} / {progress.total.toLocaleString()}
            </span>
          </div>
          <div className="w-full bg-dark-bg rounded-full h-2 overflow-hidden">
            <div
              className="h-2 rounded-full bg-dark-accent-blue transition-all duration-300"
              style={{
                width: `${Math.min(100, (progress.completed / progress.total) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Error display */}
      {state === 'error' && errorMessage && (
        <div className="bg-red-900/20 border border-red-800/50 rounded-lg px-4 py-3 flex items-start space-x-3">
          <svg
            className="w-5 h-5 text-red-400 shrink-0 mt-0.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <p className="text-sm text-red-300">{errorMessage}</p>
        </div>
      )}

      {/* Summary stats */}
      {summary && <SummaryGrid summary={summary} />}

      {/* Results table */}
      {results.length > 0 && <ResultsTable results={results} />}
    </div>
  );
}
