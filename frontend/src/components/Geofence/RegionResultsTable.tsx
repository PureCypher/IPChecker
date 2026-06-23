import { useState, Fragment } from 'react';
import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';
import { GlassPanel } from '../glass/GlassPanel.js';

interface Props {
  results: GeofenceFetchResult[];
  verdict: GeofenceVerdict | null;
}

export function RegionResultsTable({ results, verdict }: Props): JSX.Element {
  const [openRow, setOpenRow] = useState<string | null>(null);

  if (results.length === 0) {
    return <div className="font-sans text-sm text-text-muted">Waiting for results…</div>;
  }

  const sigs = verdict?.divergencePerRegion ?? {};
  const torBlocked = new Set(verdict?.torBlockedRegions ?? []);

  return (
    <GlassPanel accent="scan" className="overflow-x-auto p-0">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="px-3 py-2 font-mono text-xs uppercase tracking-wide text-text-muted">
              Region
            </th>
            <th scope="col" className="px-3 py-2 font-mono text-xs uppercase tracking-wide text-text-muted">
              Status
            </th>
            <th scope="col" className="px-3 py-2 font-mono text-xs uppercase tracking-wide text-text-muted">
              Final URL
            </th>
            <th scope="col" className="px-3 py-2 font-mono text-xs uppercase tracking-wide text-text-muted">
              Body hash
            </th>
            <th scope="col" className="px-3 py-2 font-mono text-xs uppercase tracking-wide text-text-muted">
              TTFB
            </th>
            <th scope="col" className="px-3 py-2 font-mono text-xs uppercase tracking-wide text-text-muted">
              Flags
            </th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => {
            const flags = sigs[r.region] ?? [];
            const flagText = torBlocked.has(r.region)
              ? ['tor-blocked']
              : flags.length > 0
                ? flags
                : r.error
                  ? ['error']
                  : ['—'];

            const isOpen = openRow === r.region;
            const hasError = Boolean(r.error) || torBlocked.has(r.region);

            return (
              <Fragment key={r.region}>
                <tr
                  className={[
                    'border-t border-border cursor-pointer transition-colors duration-100',
                    'hover:bg-glass/30',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal',
                    hasError ? 'text-alert' : 'text-text',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => setOpenRow(isOpen ? null : r.region)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setOpenRow(isOpen ? null : r.region);
                    }
                  }}
                >
                  <td className="px-3 py-2 font-mono text-xs uppercase text-scan">
                    {r.region}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{r.status ?? '—'}</td>
                  <td className="max-w-xs truncate px-3 py-2 font-mono text-xs">
                    {r.finalUrl ?? r.error ?? '—'}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-text-muted">
                    {r.bodyHash?.slice(0, 8) ?? '—'}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.ttfbMs != null ? `${r.ttfbMs} ms` : '—'}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {flagText.map((f) => (
                        <span
                          key={f}
                          className="rounded-pill border border-border bg-glass/40 px-2 py-0.5 font-mono text-[0.65rem] text-text-muted"
                        >
                          {f}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-t border-border">
                    <td colSpan={6} className="bg-void px-3 py-0">
                      <DetailRow result={r} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </GlassPanel>
  );
}

function DetailRow({ result }: { result: GeofenceFetchResult }): JSX.Element {
  return (
    <div className="py-3 text-xs">
      <div className="mb-2 font-mono text-[0.7rem] uppercase tracking-wide text-scan">
        // Details — {result.region}
      </div>
      {result.error ? (
        <pre className="font-mono text-alert">{result.error}</pre>
      ) : (
        <>
          {result.redirectChain.length > 0 && (
            <div className="mb-3">
              <div className="mb-1 font-mono text-[0.7rem] uppercase tracking-wide text-text-muted">
                Redirect chain
              </div>
              <ol className="list-decimal pl-5 font-mono text-text-muted">
                {result.redirectChain.map((h, i) => (
                  <li key={i}>
                    <span className="text-amber">{h.status}</span>
                    {' → '}
                    <span className="text-scan">{h.location}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="mb-3">
            <div className="mb-1 font-mono text-[0.7rem] uppercase tracking-wide text-text-muted">
              Headers
            </div>
            <pre className="whitespace-pre-wrap break-words font-mono text-text-muted">
              {Object.entries(result.headers ?? {})
                .map(([k, v]) => `${k}: ${v}`)
                .join('\n')}
            </pre>
          </div>
          <div>
            <div className="mb-1 font-mono text-[0.7rem] uppercase tracking-wide text-text-muted">
              Body snippet
            </div>
            <pre className="whitespace-pre-wrap break-words font-mono text-text-muted">
              {result.bodySnippet}
            </pre>
          </div>
        </>
      )}
    </div>
  );
}
