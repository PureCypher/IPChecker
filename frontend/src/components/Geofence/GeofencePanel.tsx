import { useState } from 'react';
import { useGeofenceStream } from '../../hooks/useGeofenceStream';
import { VerdictBanner } from './VerdictBanner';
import { RegionResultsTable } from './RegionResultsTable';
import { RegionSelector } from './RegionSelector';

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
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="geofence-url" className="block text-sm font-medium mb-1">
            URL to check
          </label>
          <div className="flex gap-2">
            <input
              id="geofence-url"
              type="url"
              required
              placeholder="https://example.com/"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={stream.isStreaming}
              className="flex-1 rounded border border-dark-border bg-dark-surface px-3 py-2 text-sm focus:border-dark-accent-blue focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={stream.isStreaming || !url.trim()}
              className="rounded bg-dark-accent-blue px-4 py-2 text-sm text-dark-bg disabled:opacity-50"
            >
              {stream.isStreaming ? 'Checking…' : 'Check geofence'}
            </button>
            {stream.isStreaming && (
              <button
                type="button"
                onClick={stream.cancel}
                className="rounded border border-dark-border px-3 py-2 text-sm"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs text-dark-text-muted hover:text-dark-accent-blue"
          >
            {showAdvanced ? '▾ Hide regions' : '▸ Advanced: select regions'}
          </button>
          {showAdvanced && (
            <div className="mt-2">
              <RegionSelector selected={regions} onChange={setRegions} />
            </div>
          )}
        </div>
      </form>

      {stream.error && (
        <div className="rounded border border-red-500 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {stream.error}
        </div>
      )}

      <VerdictBanner verdict={stream.verdict} isStreaming={stream.isStreaming} />

      <RegionResultsTable results={stream.results} verdict={stream.verdict} />
    </div>
  );
}
