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
      .then((b) => {
        if (!cancelled) setRegions(b.regions);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unknown error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = (code: string): void => {
    onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  };

  if (error) {
    return (
      <div className="flex items-center gap-2 font-sans text-sm text-alert">
        <svg
          aria-hidden="true"
          className="h-4 w-4 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v3.75m9.303 3.376c.866 1.5-.217 3.374-1.948 3.374H4.645c-1.73 0-2.813-1.874-1.948-3.374L10.051 3.378c.866-1.5 3.032-1.5 3.898 0l7.354 12.748zM12 15.75h.007v.008H12v-.008z"
          />
        </svg>
        Failed to load regions: {error}
      </div>
    );
  }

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
            title={r.healthy ? r.name : `${r.name} (unavailable)`}
            className={[
              'rounded-pill border px-3 py-1 font-mono text-xs uppercase tracking-wide',
              'transition-colors duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-1 focus-visible:ring-offset-void',
              active
                ? 'border-signal/30 bg-signal/10 text-signal'
                : 'border-border bg-transparent text-text-muted hover:border-scan/40 hover:text-scan',
              !r.healthy ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {r.code.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
