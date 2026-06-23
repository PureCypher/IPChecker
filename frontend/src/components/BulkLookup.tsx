import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import type { BulkLookupResponse } from '@ipintel/shared';
import { GlassPanel } from './glass/GlassPanel.js';
import { BulkResultsPanel } from './BulkResultsPanel.js';

interface BulkLookupProps {
  onResultSelect: (ip: string) => void;
}

export function BulkLookup({ onResultSelect }: BulkLookupProps) {
  const [ipText, setIpText] = useState('');
  const [results, setResults] = useState<BulkLookupResponse | null>(null);
  const [includeAI, setIncludeAI] = useState(false);

  const bulkLookupMutation = useMutation({
    mutationFn: async (ips: string[]) => {
      const response = await fetch('/api/v1/lookup/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ips, forceRefresh: false, includeLLMAnalysis: includeAI }),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Bulk lookup failed');
      }
      return response.json() as Promise<BulkLookupResponse>;
    },
    onSuccess: (data) => {
      setResults(data);
      toast.success(`Processed ${data.summary.total} IPs in ${data.summary.processingTimeMs}ms`);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ips = ipText
      .split(/[\n,\s]+/)
      .map((ip) => ip.trim())
      .filter((ip) => ip.length > 0);
    if (ips.length === 0) { toast.error('Please enter at least one IP address'); return; }
    if (ips.length > 100) { toast.error('Maximum 100 IPs per request'); return; }
    bulkLookupMutation.mutate(ips);
  };

  const exportResults = (format: 'json' | 'csv') => {
    if (!results) return;
    let content: string;
    let filename: string;
    let mimeType: string;

    if (format === 'json') {
      content = JSON.stringify(results, null, 2);
      filename = `bulk-lookup-${Date.now()}.json`;
      mimeType = 'application/json';
    } else {
      const headers = ['IP', 'Status', 'Country', 'City', 'ASN', 'Org', 'Risk Level', 'Abuse Score', 'Error'];
      const rows = results.results.map((r) => {
        if (r.success && r.data) {
          return [
            r.ip, 'Success',
            r.data.location?.country || '',
            r.data.location?.city || '',
            r.data.asn || '',
            r.data.org || '',
            r.data.threat?.riskLevel || '',
            r.data.threat?.abuseScore?.toString() || '',
            '',
          ];
        }
        return [r.ip, 'Failed', '', '', '', '', '', '', r.error || ''];
      });
      content = [headers.join(','), ...rows.map((r) => r.map((c) => `"${c}"`).join(','))].join('\n');
      filename = `bulk-lookup-${Date.now()}.csv`;
      mimeType = 'text/csv';
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${results.results.length} results as ${format.toUpperCase()}`);
  };

  return (
    <div className="space-y-6 animate-panel-in">
      {/* Input panel */}
      <GlassPanel accent="scan" className="p-6">
        <p className="section-heading mb-1">Bulk</p>
        <h3 className="font-display text-xl font-semibold text-text flex items-center gap-2 mb-5 mt-1">
          <svg
            className="w-5 h-5 text-scan"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
          </svg>
          Bulk IP Lookup
        </h3>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="section-heading mb-1 block" htmlFor="bulk-ip-textarea">
              IP addresses
            </label>
            <p className="font-sans text-xs text-text-muted mb-2">
              One per line, comma or space separated
            </p>
            <textarea
              id="bulk-ip-textarea"
              value={ipText}
              onChange={(e) => setIpText(e.target.value)}
              className="w-full min-h-[120px] font-mono text-sm bg-void border border-border rounded-input px-3 py-2 text-text placeholder:text-text-muted resize-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/50 focus-visible:border-signal/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              placeholder={'8.8.8.8\n1.1.1.1\n208.67.222.222'}
              disabled={bulkLookupMutation.isPending}
            />
          </div>

          {/* AI analysis toggle */}
          <label className="flex items-center gap-3 cursor-pointer select-none group">
            <span className="relative flex-shrink-0 w-4 h-4">
              <input
                type="checkbox"
                checked={includeAI}
                onChange={(e) => setIncludeAI(e.target.checked)}
                className="peer absolute inset-0 opacity-0 w-4 h-4 cursor-pointer"
                disabled={bulkLookupMutation.isPending}
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded border border-border bg-void peer-checked:bg-signal/10 peer-checked:border-signal/50 peer-focus-visible:ring-2 peer-focus-visible:ring-signal/50 transition-colors"
              />
              <svg
                aria-hidden="true"
                className="absolute inset-0 w-4 h-4 text-signal opacity-0 peer-checked:opacity-100 transition-opacity"
                viewBox="0 0 16 16"
                fill="currentColor"
              >
                <path d="M12.207 4.793a1 1 0 010 1.414l-5 5a1 1 0 01-1.414 0l-2-2a1 1 0 011.414-1.414L6.5 9.086l4.293-4.293a1 1 0 011.414 0z" />
              </svg>
            </span>
            <span className="font-mono text-sm text-text-muted group-hover:text-text transition-colors">
              Include AI analysis <span className="text-amber">(slower)</span>
            </span>
          </label>

          {/* Submit */}
          <button
            type="submit"
            disabled={bulkLookupMutation.isPending || !ipText.trim()}
            className="w-full flex items-center justify-center gap-2 rounded-input border border-signal/30 bg-signal/10 px-4 py-2.5 font-mono text-sm text-signal hover:bg-signal/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {bulkLookupMutation.isPending ? (
              <>
                <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                Processing...
              </>
            ) : (
              'Lookup IPs'
            )}
          </button>
        </form>
      </GlassPanel>

      {/* Results */}
      {results && (
        <BulkResultsPanel
          results={results}
          onResultSelect={onResultSelect}
          onExport={exportResults}
        />
      )}

      {/* Error state */}
      {bulkLookupMutation.isError && !results && (
        <GlassPanel accent="alert" className="p-4 flex items-center gap-3">
          <svg
            className="w-5 h-5 text-alert flex-shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
            />
          </svg>
          <span className="font-mono text-sm text-alert">
            {bulkLookupMutation.error?.message ?? 'Lookup failed'}
          </span>
        </GlassPanel>
      )}
    </div>
  );
}
