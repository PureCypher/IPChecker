import { useState } from 'react';
import type { ReverseDnsResult } from '@ipintel/shared';

interface ReverseDnsExportProps {
  results: ReverseDnsResult[];
  disabled?: boolean;
}

function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function buildCsv(results: ReverseDnsResult[]): string {
  const header = ['ip', 'primaryHostname', 'hostnames', 'forwardConfirmed', 'status', 'responseTimeMs', 'cached'];
  const rows = results.map((r) => [
    r.ip,
    r.primaryHostname ?? '',
    (r.hostnames ?? []).join(';'),
    String(r.forwardConfirmed),
    r.status,
    String(r.responseTimeMs),
    String(r.cached),
  ]);
  return [header, ...rows].map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\n');
}

function buildClipboardText(results: ReverseDnsResult[]): string {
  return results
    .map((r) => `${r.ip}\t${r.primaryHostname ?? ''}\t${String(r.forwardConfirmed)}`)
    .join('\n');
}

const baseButtonClass = [
  'flex items-center gap-1.5 px-3 py-1.5 rounded-input text-xs font-mono font-medium transition-colors',
  'border border-border bg-glass text-text',
  'hover:border-scan/40 hover:text-scan',
  'disabled:opacity-40 disabled:cursor-not-allowed',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-1 focus-visible:ring-offset-void',
].join(' ');

export function ReverseDnsExport({ results, disabled = false }: ReverseDnsExportProps) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  const handleExportCsv = () => {
    const csv = buildCsv(results);
    downloadFile(csv, 'reverse-dns-results.csv', 'text/csv');
  };

  const handleExportJson = () => {
    const json = JSON.stringify(results, null, 2);
    downloadFile(json, 'reverse-dns-results.json', 'application/json');
  };

  const handleCopy = async () => {
    const text = buildClipboardText(results);
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('copied');
      setTimeout(() => setCopyStatus('idle'), 2000);
    } catch {
      setCopyStatus('error');
      setTimeout(() => setCopyStatus('idle'), 2000);
    }
  };

  const isDisabled = disabled || results.length === 0;

  return (
    <div className="flex items-center gap-2">
      {/* CSV download */}
      <button
        onClick={handleExportCsv}
        disabled={isDisabled}
        className={baseButtonClass}
        title="Download as CSV"
      >
        {/* Table icon */}
        <svg className="w-3.5 h-3.5 text-signal" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
          />
        </svg>
        <span>CSV</span>
      </button>

      {/* JSON download */}
      <button
        onClick={handleExportJson}
        disabled={isDisabled}
        className={baseButtonClass}
        title="Download as JSON"
      >
        {/* Document icon */}
        <svg className="w-3.5 h-3.5 text-scan" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
          />
        </svg>
        <span>JSON</span>
      </button>

      {/* Copy to clipboard */}
      <button
        onClick={handleCopy}
        disabled={isDisabled}
        className={baseButtonClass}
        title="Copy to clipboard (tab-separated)"
      >
        {copyStatus === 'copied' ? (
          <>
            <svg className="w-3.5 h-3.5 text-signal" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <span className="text-signal">Copied</span>
          </>
        ) : copyStatus === 'error' ? (
          <>
            <svg className="w-3.5 h-3.5 text-alert" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
            <span className="text-alert">Failed</span>
          </>
        ) : (
          <>
            <svg className="w-3.5 h-3.5" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </svg>
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
}
