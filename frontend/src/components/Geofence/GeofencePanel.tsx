import { useState } from 'react';
import { useGeofenceStream } from '../../hooks/useGeofenceStream.js';
import { GlassPanel } from '../glass/GlassPanel.js';
import { VerdictBanner } from './VerdictBanner.js';
import { RegionResultsTable } from './RegionResultsTable.js';
import { RegionSelector } from './RegionSelector.js';

const DEFAULT_REGIONS = ['us', 'gb', 'de', 'fr', 'nl', 'jp'];

export function GeofencePanel(): JSX.Element {
  const [url, setUrl] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [regions, setRegions] = useState<string[]>(DEFAULT_REGIONS);
  const stream = useGeofenceStream();

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!url.trim()) return;
    void stream.start(url.trim(), regions.length === 0 ? undefined : regions);
  };

  return (
    <div className="space-y-4">
      <GlassPanel accent="scan" className="p-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          {/* URL input row */}
          <div>
            <label
              htmlFor="geofence-url"
              className="section-heading mb-2 block"
            >
              URL to check
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="geofence-url"
                type="url"
                required
                placeholder="https://example.com/"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={stream.isStreaming}
                className={[
                  'flex-1 rounded-input border border-border bg-void px-3 py-2',
                  'font-mono text-sm text-text placeholder:text-text-muted',
                  'transition-colors duration-150',
                  'focus:border-scan/50 focus:outline-none focus:ring-2 focus:ring-scan/20',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                ]
                  .join(' ')}
              />
              <button
                type="submit"
                disabled={stream.isStreaming || !url.trim()}
                className={[
                  'shrink-0 rounded-input border border-signal/30 bg-signal/10 px-4 py-2',
                  'font-mono text-sm text-signal',
                  'transition-colors duration-150',
                  'hover:border-signal/50 hover:bg-signal/20',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-1 focus-visible:ring-offset-void',
                  'disabled:cursor-not-allowed disabled:opacity-40',
                ]
                  .join(' ')}
              >
                {stream.isStreaming ? 'Checking…' : 'Check geofence'}
              </button>
              {stream.isStreaming && (
                <button
                  type="button"
                  onClick={stream.cancel}
                  className={[
                    'shrink-0 rounded-input border border-border px-3 py-2',
                    'font-mono text-sm text-text-muted',
                    'transition-colors duration-150',
                    'hover:border-alert/40 hover:text-alert',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-alert focus-visible:ring-offset-1 focus-visible:ring-offset-void',
                  ]
                    .join(' ')}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>

          {/* Advanced toggle */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={[
                'font-mono text-xs text-text-muted',
                'transition-colors duration-150',
                'hover:text-scan',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-scan focus-visible:rounded',
              ]
                .join(' ')}
              aria-expanded={showAdvanced}
            >
              {showAdvanced ? '▾ Hide regions' : '▸ Advanced: select regions'}
            </button>
            {showAdvanced && (
              <div className="mt-3">
                <RegionSelector selected={regions} onChange={setRegions} />
              </div>
            )}
          </div>
        </form>
      </GlassPanel>

      {stream.error && (
        <GlassPanel accent="alert" className="flex items-center gap-3 px-4 py-3">
          <svg
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-alert"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
            />
          </svg>
          <span className="font-sans text-sm text-alert">{stream.error}</span>
        </GlassPanel>
      )}

      <VerdictBanner verdict={stream.verdict} isStreaming={stream.isStreaming} />

      <RegionResultsTable results={stream.results} verdict={stream.verdict} />
    </div>
  );
}
