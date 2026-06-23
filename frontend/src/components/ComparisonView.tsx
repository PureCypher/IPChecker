import { useState, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { apiClient } from '@/lib/api';
import type { CorrelatedIpRecord } from '@ipintel/shared';
import { GlassPanel } from './glass/GlassPanel.js';
import { ComparisonInput } from './Compare/ComparisonInput.js';
import { ComparisonTable } from './Compare/ComparisonTable.js';

export interface ComparisonEntry {
  ip: string;
  loading: boolean;
  result: CorrelatedIpRecord | null;
  error: string | null;
}

const IP_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;

export function ComparisonView() {
  const [ipText, setIpText] = useState('');
  const [entries, setEntries] = useState<ComparisonEntry[]>([]);
  const [isComparing, setIsComparing] = useState(false);

  const handleCompare = useCallback(async () => {
    const ips = ipText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const uniqueIps = [...new Set(ips)];

    if (uniqueIps.length < 2) {
      toast.error('Enter at least 2 IP addresses to compare');
      return;
    }

    if (uniqueIps.length > 4) {
      toast.error('Maximum 4 IP addresses for comparison');
      return;
    }

    const invalid = uniqueIps.filter((ip) => !IP_REGEX.test(ip));
    if (invalid.length > 0) {
      toast.error(`Invalid IP format: ${invalid.join(', ')}`);
      return;
    }

    setIsComparing(true);

    const initial: ComparisonEntry[] = uniqueIps.map((ip) => ({
      ip,
      loading: true,
      result: null,
      error: null,
    }));
    setEntries(initial);

    const promises = uniqueIps.map(async (ip, idx) => {
      try {
        const result = await apiClient.lookupIp({
          ip,
          forceRefresh: false,
          includeLLMAnalysis: false,
        });
        setEntries((prev) => {
          const next = [...prev];
          const entry = next[idx];
          if (entry) {
            next[idx] = { ...entry, loading: false, result, error: null };
          }
          return next;
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Lookup failed';
        setEntries((prev) => {
          const next = [...prev];
          const entry = next[idx];
          if (entry) {
            next[idx] = { ...entry, loading: false, result: null, error: message };
          }
          return next;
        });
      }
    });

    await Promise.allSettled(promises);
    setIsComparing(false);
    toast.success('Comparison complete');
  }, [ipText]);

  const handleClear = useCallback(() => {
    setIpText('');
    setEntries([]);
  }, []);

  const successEntries = entries.filter((e) => e.result !== null);
  const errorEntries = entries.filter((e) => e.error !== null);
  const hasResults = entries.length > 0;
  const anyLoading = entries.some((e) => e.loading);

  return (
    <div className="space-y-6">
      {/* IP entry */}
      <ComparisonInput
        ipText={ipText}
        isComparing={isComparing}
        hasResults={hasResults}
        onIpTextChange={setIpText}
        onCompare={handleCompare}
        onClear={handleClear}
      />

      {/* Loading progress */}
      {anyLoading && (
        <GlassPanel accent="scan" className="p-6 animate-panel-in">
          <div className="flex items-center gap-4">
            <div
              className="w-7 h-7 rounded-full border-2 border-scan border-t-transparent animate-spin shrink-0"
              role="status"
              aria-label="Loading"
            />
            <div>
              <p className="text-text font-sans font-medium">Looking up IP addresses…</p>
              <p className="text-sm text-text-muted font-sans mt-0.5">
                {entries.filter((e) => !e.loading).length}/{entries.length} complete
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            {entries.map((entry) => (
              <div
                key={entry.ip}
                className="flex items-center gap-2 p-2 rounded-input bg-void/40 border border-border"
              >
                {entry.loading ? (
                  <div
                    className="w-4 h-4 rounded-full border-2 border-scan border-t-transparent animate-spin shrink-0"
                    aria-hidden="true"
                  />
                ) : entry.error ? (
                  <span className="w-4 h-4 text-alert shrink-0 font-mono text-xs leading-none flex items-center justify-center" aria-hidden="true">
                    ✕
                  </span>
                ) : (
                  <span className="w-4 h-4 text-signal shrink-0 font-mono text-xs leading-none flex items-center justify-center" aria-hidden="true">
                    ✓
                  </span>
                )}
                <span className="font-mono text-sm text-text-muted truncate">{entry.ip}</span>
              </div>
            ))}
          </div>
        </GlassPanel>
      )}

      {/* Lookup errors */}
      {errorEntries.length > 0 && !anyLoading && (
        <GlassPanel accent="alert" className="p-6 animate-panel-in">
          <h4 className="font-mono text-xs uppercase tracking-widest text-alert mb-3">
            // Lookup Errors
          </h4>
          <div className="space-y-1.5">
            {errorEntries.map((e) => (
              <div key={e.ip} className="flex items-baseline gap-2 text-sm">
                <span className="font-mono text-text shrink-0">{e.ip}</span>
                <span className="text-text-muted">—</span>
                <span className="text-alert font-sans">{e.error}</span>
              </div>
            ))}
          </div>
        </GlassPanel>
      )}

      {/* Comparison table */}
      {successEntries.length >= 2 && !anyLoading && (
        <ComparisonTable successEntries={successEntries} />
      )}

      {/* Single result fallback */}
      {!anyLoading && successEntries.length === 1 && entries.length > 1 && (
        <GlassPanel accent="amber" className="p-5 animate-panel-in">
          <p className="text-text-muted font-sans text-sm">
            Only one IP returned results. At least 2 successful lookups are needed for comparison.
          </p>
        </GlassPanel>
      )}
    </div>
  );
}
