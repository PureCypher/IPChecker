import { useState } from 'react';
import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';

interface Props {
  results: GeofenceFetchResult[];
  verdict: GeofenceVerdict | null;
}

export function RegionResultsTable({ results, verdict }: Props): JSX.Element {
  const [openRow, setOpenRow] = useState<string | null>(null);
  if (results.length === 0) {
    return <div className="text-dark-text-muted text-sm">Waiting for results…</div>;
  }
  const sigs = verdict?.divergencePerRegion ?? {};
  const torBlocked = new Set(verdict?.torBlockedRegions ?? []);
  return (
    <div className="overflow-x-auto rounded border border-dark-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-dark-surface/40 text-dark-text-secondary">
          <tr>
            <th className="px-3 py-2">Region</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Final URL</th>
            <th className="px-3 py-2">Body hash</th>
            <th className="px-3 py-2">TTFB</th>
            <th className="px-3 py-2">Flags</th>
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
            return (
              <tr
                key={r.region}
                className="border-t border-dark-border hover:bg-dark-surface/40 cursor-pointer"
                onClick={() => setOpenRow(openRow === r.region ? null : r.region)}
              >
                <td className="px-3 py-2 font-mono uppercase">{r.region}</td>
                <td className="px-3 py-2">{r.status ?? '—'}</td>
                <td className="px-3 py-2 truncate max-w-md">{r.finalUrl ?? r.error ?? '—'}</td>
                <td className="px-3 py-2 font-mono text-xs">{r.bodyHash?.slice(0, 8) ?? '—'}</td>
                <td className="px-3 py-2">{r.ttfbMs != null ? `${r.ttfbMs} ms` : '—'}</td>
                <td className="px-3 py-2">
                  <div className="flex gap-1 flex-wrap">
                    {flagText.map((f) => (
                      <span key={f} className="px-1.5 py-0.5 rounded bg-dark-surface text-xs">
                        {f}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {openRow && (
        <DetailRow result={results.find((r) => r.region === openRow)!} />
      )}
    </div>
  );
}

function DetailRow({ result }: { result: GeofenceFetchResult }): JSX.Element {
  return (
    <div className="border-t border-dark-border bg-dark-surface/20 p-3 text-xs">
      <div className="font-semibold mb-2">Details — {result.region}</div>
      {result.error ? (
        <pre className="text-red-300">{result.error}</pre>
      ) : (
        <>
          {result.redirectChain.length > 0 && (
            <div className="mb-2">
              <div className="font-medium mb-1">Redirect chain</div>
              <ol className="list-decimal pl-5">
                {result.redirectChain.map((h, i) => (
                  <li key={i}>{h.status} → {h.location}</li>
                ))}
              </ol>
            </div>
          )}
          <div className="mb-2">
            <div className="font-medium mb-1">Headers</div>
            <pre className="whitespace-pre-wrap break-words">
              {Object.entries(result.headers ?? {})
                .map(([k, v]) => `${k}: ${v}`)
                .join('\n')}
            </pre>
          </div>
          <div>
            <div className="font-medium mb-1">Body snippet</div>
            <pre className="whitespace-pre-wrap break-words">{result.bodySnippet}</pre>
          </div>
        </>
      )}
    </div>
  );
}
