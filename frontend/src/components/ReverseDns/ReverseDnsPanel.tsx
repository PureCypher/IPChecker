import { useState, useCallback } from 'react';
import { useReverseDnsLookup } from '../../hooks/useReverseDnsLookup';
import { GlassPanel } from '../glass/GlassPanel.js';
import { CsvDropZone } from './CsvDropZone.js';
import { SummaryGrid } from './SummaryGrid.js';
import { ResultsTable } from './ResultsTable.js';

const IP_LIMIT = 10_000;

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

  const progressPct =
    progress.total > 0 ? Math.min(100, (progress.completed / progress.total) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Page heading */}
      <div>
        <p className="section-heading">Reverse DNS</p>
        <h2 className="font-display text-xl text-text mt-1">Reverse DNS Lookup</h2>
        <p className="text-sm font-sans text-text-muted mt-1">
          Batch reverse DNS resolution with forward-confirmed reverse DNS (FCrDNS) validation.
        </p>
      </div>

      {/* File upload */}
      <CsvDropZone onIpsExtracted={handleFileIpsExtracted} disabled={isResolving} />

      {/* IP input section */}
      <GlassPanel className="p-4 space-y-3">
        <label htmlFor="rdns-ip-input" className="block font-mono text-xs uppercase tracking-wider text-scan">
          IP Addresses
        </label>
        <textarea
          id="rdns-ip-input"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={
            'Paste IPs separated by newlines or commas\ne.g. 1.1.1.1, 8.8.8.8\n     192.168.1.1'
          }
          rows={6}
          disabled={isResolving}
          className={[
            'w-full bg-void border border-border rounded-input px-3 py-2',
            'text-sm font-mono text-text placeholder-text-muted',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:border-signal/40',
            'disabled:opacity-50 disabled:cursor-not-allowed resize-y',
          ].join(' ')}
        />

        {/* Parse metadata */}
        {inputText.trim().length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-text-muted">
            <span>
              Parsed:{' '}
              <span className="text-text font-medium">{parsedIps.length.toLocaleString()}</span>
            </span>
            {uniqueIps.length !== parsedIps.length && (
              <span>
                Unique:{' '}
                <span className="text-text font-medium">{uniqueIps.length.toLocaleString()}</span>
              </span>
            )}
            {isOverLimit && (
              <span className="text-alert font-medium">
                ✕ Limit exceeded — maximum {IP_LIMIT.toLocaleString()} unique IPs per request.
              </span>
            )}
          </div>
        )}

        {/* Action buttons */}
        <div className="flex items-center gap-3">
          {isResolving ? (
            <button
              onClick={cancel}
              className={[
                'px-4 py-2 rounded-input text-sm font-mono font-medium transition-colors',
                'bg-alert/10 text-alert border border-alert/40',
                'hover:bg-alert/20',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-alert/60 focus-visible:ring-offset-1 focus-visible:ring-offset-void',
              ].join(' ')}
            >
              ✕ Cancel
            </button>
          ) : (
            <button
              onClick={handleResolve}
              disabled={!canResolve}
              className={[
                'px-4 py-2 rounded-input text-sm font-mono font-medium transition-colors',
                'bg-signal/10 text-signal border border-signal/30',
                'hover:bg-signal/20',
                'disabled:opacity-40 disabled:cursor-not-allowed',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-1 focus-visible:ring-offset-void',
              ].join(' ')}
            >
              ▶ Resolve
            </button>
          )}

          {(inputText.trim().length > 0 || results.length > 0) && !isResolving && (
            <button
              onClick={handleClear}
              className={[
                'px-4 py-2 rounded-input text-sm font-mono font-medium transition-colors',
                'text-text-muted border border-border',
                'hover:text-text hover:border-border/60',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-1 focus-visible:ring-offset-void',
              ].join(' ')}
            >
              Clear
            </button>
          )}
        </div>
      </GlassPanel>

      {/* Progress bar */}
      {isResolving && progress.total > 0 && (
        <GlassPanel className="p-4 space-y-2">
          <div className="flex justify-between text-xs font-mono text-text-muted">
            <span>Resolving…</span>
            <span>
              {progress.completed.toLocaleString()} / {progress.total.toLocaleString()}
            </span>
          </div>
          <div
            className="w-full bg-void rounded-full h-1.5 overflow-hidden border border-border/40"
            role="progressbar"
            aria-valuenow={Math.round(progressPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="DNS resolution progress"
          >
            <div
              className="h-full rounded-full bg-scan transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </GlassPanel>
      )}

      {/* Error display */}
      {state === 'error' && errorMessage && (
        <GlassPanel accent="alert" className="px-4 py-3 flex items-start gap-3">
          <svg
            className="w-5 h-5 text-alert shrink-0 mt-0.5"
            aria-hidden="true"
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
          <p className="text-sm font-sans text-alert" role="alert">
            {errorMessage}
          </p>
        </GlassPanel>
      )}

      {/* Summary stats */}
      {summary && <SummaryGrid summary={summary} />}

      {/* Results table */}
      {results.length > 0 && <ResultsTable results={results} />}
    </div>
  );
}
