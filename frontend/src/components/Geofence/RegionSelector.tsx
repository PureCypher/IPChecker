import { useEffect, useState } from 'react';
import type { GeofenceRegion } from '@ipintel/shared';

interface Props {
  selected: string[];
  onChange: (codes: string[]) => void;
}

export function RegionSelector({ selected, onChange }: Props): JSX.Element {
  const [regions, setRegions] = useState<GeofenceRegion[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/geofence/regions')
      .then((r) => r.json() as Promise<{ regions: GeofenceRegion[] }>)
      .then((b) => { if (!cancelled) setRegions(b.regions); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, []);

  const toggle = (code: string): void => {
    onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  };

  if (error) return <div className="text-sm text-red-400">Failed to load regions: {error}</div>;

  return (
    <div className="flex flex-wrap gap-2">
      {regions.map((r) => {
        const active = selected.includes(r.code);
        return (
          <button
            key={r.code}
            type="button"
            disabled={!r.healthy}
            onClick={() => toggle(r.code)}
            className={`px-2 py-1 rounded text-xs border ${
              active
                ? 'bg-dark-accent-blue text-dark-bg border-dark-accent-blue'
                : 'border-dark-border text-dark-text-secondary hover:border-dark-accent-blue'
            } disabled:opacity-50 disabled:cursor-not-allowed`}
            title={r.healthy ? r.name : `${r.name} (unavailable)`}
          >
            {r.code.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
