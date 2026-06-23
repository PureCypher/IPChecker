import { GlassPanel } from '../glass/GlassPanel.js';

interface ComparisonInputProps {
  ipText: string;
  isComparing: boolean;
  hasResults: boolean;
  onIpTextChange: (value: string) => void;
  onCompare: () => void;
  onClear: () => void;
}

/**
 * ComparisonInput — glass IP entry area for the Compare feature.
 *
 * Renders a frosted panel containing a textarea for IP entry and
 * action buttons (Compare / Clear). The spinner uses scan-tinted
 * border per the Elevated Cyber-Glass spec.
 */
export function ComparisonInput({
  ipText,
  isComparing,
  hasResults,
  onIpTextChange,
  onCompare,
  onClear,
}: ComparisonInputProps) {
  return (
    <GlassPanel accent="scan" className="p-6 animate-panel-in">
      <div className="flex items-center gap-3 mb-5">
        <svg
          className="w-5 h-5 text-scan shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
          />
        </svg>
        <div>
          <p className="section-heading mb-1">Compare</p>
          <h3 className="font-display text-xl font-semibold text-text mt-1">IP Comparison</h3>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label
            htmlFor="compare-ip-input"
            className="block font-sans text-sm text-text-muted mb-2"
          >
            Enter 2–4 IP addresses (one per line or comma-separated)
          </label>
          <textarea
            id="compare-ip-input"
            value={ipText}
            onChange={(e) => onIpTextChange(e.target.value)}
            className="w-full min-h-[100px] rounded-input bg-void/60 border border-border text-text font-mono text-sm px-3 py-2.5 placeholder:text-text-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-scan/60 focus-visible:border-scan/40 transition-colors resize-y disabled:opacity-50"
            placeholder={'8.8.8.8\n1.1.1.1\n208.67.222.222'}
            disabled={isComparing}
            aria-label="IP addresses to compare"
          />
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCompare}
            disabled={isComparing || !ipText.trim()}
            className="flex-1 flex items-center justify-center gap-2 rounded-input px-4 py-2.5 font-mono text-sm font-semibold uppercase tracking-wide bg-signal/15 border border-signal/30 text-signal hover:bg-signal/25 hover:border-signal/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {isComparing ? (
              <>
                <svg
                  className="w-4 h-4 animate-spin border-2 border-scan border-t-transparent rounded-full shrink-0"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                />
                <span>Comparing…</span>
              </>
            ) : (
              <>
                <svg
                  className="w-4 h-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
                  />
                </svg>
                <span>Compare IPs</span>
              </>
            )}
          </button>

          {hasResults && (
            <button
              type="button"
              onClick={onClear}
              disabled={isComparing}
              className="rounded-input px-4 py-2.5 font-mono text-sm font-semibold uppercase tracking-wide bg-glass/40 border border-border text-text-muted hover:text-text hover:border-border/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-border/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    </GlassPanel>
  );
}
