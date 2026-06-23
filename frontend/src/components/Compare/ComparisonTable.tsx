import type { CorrelatedIpRecord } from '@ipintel/shared';
import { GlassPanel } from '../glass/GlassPanel.js';
import { FlagChip } from '../glass/FlagChip.js';
import { StatusBadge } from '../glass/StatusBadge.js';
import { diffBg, riskColor, abuseScoreColor } from './compare-utils.js';

interface ComparisonEntry {
  ip: string;
  loading: boolean;
  result: CorrelatedIpRecord | null;
  error: string | null;
}

interface ComparisonTableProps {
  successEntries: ComparisonEntry[];
}

type FlagKey = 'isProxy' | 'isVpn' | 'isTor' | 'isHosting';

const FLAG_ROWS: { key: FlagKey; label: 'Proxy' | 'VPN' | 'Tor' | 'Hosting' }[] = [
  { key: 'isVpn', label: 'VPN' },
  { key: 'isProxy', label: 'Proxy' },
  { key: 'isTor', label: 'Tor' },
  { key: 'isHosting', label: 'Hosting' },
];

function SectionSeparator({ label }: { label: string }) {
  return (
    <tr>
      <td colSpan={5} className="pt-5 pb-2">
        <span className="section-heading">{label}</span>
      </td>
    </tr>
  );
}

/**
 * ComparisonTable — the transpose diff table inside a GlassPanel.
 *
 * Rows: Country / City / ASN / Org / flags (FlagChip) / Risk Level /
 * Abuse Score / Provider count / Conflicts / Data Source.
 * Diff-row highlight via compare-utils (bg-signal/5 match, bg-alert/10 diverge).
 */
export function ComparisonTable({ successEntries }: ComparisonTableProps) {
  const colClass =
    successEntries.length <= 2
      ? 'w-1/2'
      : successEntries.length === 3
        ? 'w-1/3'
        : 'w-1/4';

  function collectValues<T>(fn: (r: CorrelatedIpRecord) => T): T[] {
    return successEntries.map((e) => fn(e.result!));
  }

  return (
    <GlassPanel accent="scan" className="p-6 animate-panel-in overflow-x-auto">
      <p className="section-heading mb-1">Comparison</p>
      <h4 className="font-display text-xl font-semibold text-text mt-1 mb-5">Side-by-Side Comparison</h4>

      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left py-3 pr-4 text-text-muted font-mono font-medium w-36">
              Field
            </th>
            {successEntries.map((entry) => (
              <th
                key={entry.ip}
                scope="col"
                className={`text-left py-3 px-3 text-scan font-mono font-semibold ${colClass}`}
              >
                {entry.ip}
              </th>
            ))}
          </tr>
        </thead>

        <tbody className="divide-y divide-border/40">
          {/* ── Location ─────────────────────────────── */}
          <SectionSeparator label="Location" />

          {/* Country */}
          {(() => {
            const values = collectValues((r) => r.location?.country);
            return (
              <tr className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Country</th>
                {successEntries.map((e) => (
                  <td key={e.ip} className="py-2.5 px-3 text-text font-sans">
                    {e.result!.location?.country ?? '-'}
                  </td>
                ))}
              </tr>
            );
          })()}

          {/* Region */}
          {(() => {
            const values = collectValues((r) => r.location?.region);
            return (
              <tr className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Region</th>
                {successEntries.map((e) => (
                  <td key={e.ip} className="py-2.5 px-3 text-text font-sans">
                    {e.result!.location?.region ?? '-'}
                  </td>
                ))}
              </tr>
            );
          })()}

          {/* City */}
          {(() => {
            const values = collectValues((r) => r.location?.city);
            return (
              <tr className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">City</th>
                {successEntries.map((e) => (
                  <td key={e.ip} className="py-2.5 px-3 text-text font-sans">
                    {e.result!.location?.city ?? '-'}
                  </td>
                ))}
              </tr>
            );
          })()}

          {/* ASN */}
          {(() => {
            const values = collectValues((r) => r.asn);
            return (
              <tr className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">ASN</th>
                {successEntries.map((e) => (
                  <td key={e.ip} className="py-2.5 px-3 font-mono text-text">
                    {e.result!.asn ?? '-'}
                  </td>
                ))}
              </tr>
            );
          })()}

          {/* Org */}
          {(() => {
            const values = collectValues((r) => r.org);
            return (
              <tr className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Organization</th>
                {successEntries.map((e) => (
                  <td key={e.ip} className="py-2.5 px-3 text-text-muted font-sans">
                    {e.result!.org ?? '-'}
                  </td>
                ))}
              </tr>
            );
          })()}

          {/* ── Flags ────────────────────────────────── */}
          <SectionSeparator label="Flags" />

          {FLAG_ROWS.map(({ key, label }) => {
            const values = collectValues((r) => r.flags?.[key]);
            return (
              <tr key={key} className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">{label}</th>
                {successEntries.map((e) => {
                  const val = e.result!.flags?.[key];
                  return (
                    <td key={e.ip} className="py-2.5 px-3">
                      <FlagChip label={label} active={val === true} />
                    </td>
                  );
                })}
              </tr>
            );
          })}

          {/* ── Threat Intelligence ──────────────────── */}
          <SectionSeparator label="Threat Intelligence" />

          {/* Risk Level */}
          {(() => {
            const values = collectValues((r) => r.threat?.riskLevel);
            return (
              <tr className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Risk Level</th>
                {successEntries.map((e) => {
                  const level = e.result!.threat?.riskLevel;
                  return (
                    <td key={e.ip} className={`py-2.5 px-3 font-mono ${riskColor(level)}`}>
                      {level ? level.toUpperCase() : '-'}
                    </td>
                  );
                })}
              </tr>
            );
          })()}

          {/* Abuse Score */}
          {(() => {
            const values = collectValues((r) => r.threat?.abuseScore);
            return (
              <tr className={diffBg(values)}>
                <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Abuse Score</th>
                {successEntries.map((e) => {
                  const score = e.result!.threat?.abuseScore;
                  return (
                    <td
                      key={e.ip}
                      className={`py-2.5 px-3 font-mono ${abuseScoreColor(score)}`}
                    >
                      {score !== undefined && score !== null ? (
                        <>
                          {score}/100{' '}
                          <span className="text-xs uppercase tracking-wide opacity-75">
                            {score >= 75 ? 'HIGH' : score >= 25 ? 'MED' : 'LOW'}
                          </span>
                        </>
                      ) : (
                        '-'
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })()}

          {/* ── Provider Consensus ───────────────────── */}
          <SectionSeparator label="Provider Consensus" />

          {/* Providers Succeeded */}
          <tr>
            <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Providers</th>
            {successEntries.map((e) => {
              const succeeded = e.result!.metadata?.providersSucceeded;
              const queried = e.result!.metadata?.providersQueried;
              return (
                <td key={e.ip} className="py-2.5 px-3 font-mono text-text">
                  {succeeded !== undefined && queried !== undefined
                    ? `${succeeded}/${queried}`
                    : '-'}
                </td>
              );
            })}
          </tr>

          {/* Conflicts */}
          <tr>
            <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Conflicts</th>
            {successEntries.map((e) => {
              const count = e.result!.metadata?.conflicts?.length ?? 0;
              return (
                <td
                  key={e.ip}
                  className={`py-2.5 px-3 font-mono ${count > 0 ? 'text-amber font-semibold' : 'text-text-muted'}`}
                >
                  {count > 0 ? `${count} conflict${count > 1 ? 's' : ''}` : 'None'}
                </td>
              );
            })}
          </tr>

          {/* Data Source */}
          <tr>
            <th scope="row" className="py-2.5 pr-4 text-text-muted font-sans text-left font-normal">Data Source</th>
            {successEntries.map((e) => {
              const source = e.result!.metadata?.source ?? 'live';
              const variant =
                source === 'live'
                  ? 'live'
                  : source === 'cache'
                    ? 'cache'
                    : source === 'stale'
                      ? 'stale'
                      : 'db';
              return (
                <td key={e.ip} className="py-2.5 px-3">
                  <StatusBadge variant={variant} label={String(source).toUpperCase()} />
                </td>
              );
            })}
          </tr>
        </tbody>
      </table>
    </GlassPanel>
  );
}
