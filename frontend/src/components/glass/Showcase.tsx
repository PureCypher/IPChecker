import { useState } from 'react';
import { GlassPanel, type GlassAccent } from './GlassPanel';
import { PillNav, type PillNavTab } from './PillNav';
import { FlagChip, type FlagLabel } from './FlagChip';
import { StatusBadge, type StatusVariant } from './StatusBadge';
import { ProviderRow, type ProviderStatus } from './ProviderRow';
import { MetricTile } from './MetricTile';
import { ConsensusCore, type CompletedProvider } from './ConsensusCore';

/**
 * Showcase — a screenshot-review surface that renders every Elevated
 * Cyber-Glass primitive in all its meaningful states on the --void canvas.
 *
 * Not part of the production app. Mounted only when the URL carries
 * `?showcase` (see App.tsx). Lay out in labeled font-display sections so each
 * primitive group is identifiable in a static screenshot.
 */

const ACCENTS: GlassAccent[] = ['signal', 'scan', 'amber', 'alert'];

const STATUS_VARIANTS: StatusVariant[] = [
  'live',
  'cache',
  'stale',
  'db',
  'risk-low',
  'risk-medium',
  'risk-high',
];

const FLAG_LABELS: FlagLabel[] = ['VPN', 'Proxy', 'Tor', 'Hosting', 'Mobile'];

const PROVIDER_STATUSES: ProviderStatus[] = ['success', 'timedOut', 'failed'];

const SHOWCASE_TABS: PillNavTab[] = [
  { id: 'lookup', label: 'IP Lookup' },
  { id: 'bulk', label: 'Bulk Lookup' },
  { id: 'compare', label: 'Compare' },
  { id: 'whois', label: 'WHOIS' },
  { id: 'reverseDns', label: 'Reverse DNS' },
  { id: 'geofence', label: 'Geofence' },
  { id: 'dashboard', label: 'Dashboard' },
];

/** 14 of 26 providers reported, mid-stream — last one failed for color variety. */
const MID_STREAM_PROVIDERS: CompletedProvider[] = Array.from(
  { length: 14 },
  (_, i) => ({ name: `provider-${i + 1}`, success: i !== 13 })
);

/** All 26 reported successfully — resolved clean. */
const CLEAN_PROVIDERS: CompletedProvider[] = Array.from(
  { length: 26 },
  (_, i) => ({ name: `provider-${i + 1}`, success: true })
);

/** All 26 reported, several flagged malicious. */
const MALICIOUS_PROVIDERS: CompletedProvider[] = Array.from(
  { length: 26 },
  (_, i) => ({ name: `provider-${i + 1}`, success: i % 4 !== 0 })
);

interface SectionProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

function Section({ title, subtitle, children }: SectionProps) {
  return (
    <section className="space-y-4">
      <header className="space-y-1 border-b border-border pb-2">
        <h2 className="font-display text-xl font-semibold uppercase tracking-tight text-text">
          {title}
        </h2>
        {subtitle && <p className="font-mono text-xs text-text-muted">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

export function Showcase() {
  const [activeTab, setActiveTab] = useState('lookup');
  const [expandedRow, setExpandedRow] = useState(false);

  return (
    <div className="min-h-screen bg-void px-6 py-10 text-text">
      <div className="mx-auto max-w-5xl space-y-12">
        <header className="space-y-2">
          <h1 className="font-display text-3xl font-bold uppercase tracking-tight text-text">
            Elevated Cyber-Glass — Primitive Showcase
          </h1>
          <p className="font-mono text-sm text-text-muted">
            Every glass primitive in all meaningful states on the --void canvas.
          </p>
        </header>

        {/* ── GlassPanel ── */}
        <Section title="GlassPanel" subtitle="One panel per accent; the last row is ambient (glow + entrance).">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ACCENTS.map((accent) => (
              <GlassPanel key={accent} accent={accent} className="rounded-panel p-5">
                <p className="font-display text-sm font-semibold uppercase tracking-tight text-text">
                  accent: {accent}
                </p>
                <p className="mt-2 font-mono text-xs text-text-muted">
                  Frosted base + inner {accent} ring.
                </p>
              </GlassPanel>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ACCENTS.map((accent) => (
              <GlassPanel
                key={`ambient-${accent}`}
                accent={accent}
                ambient
                className="rounded-panel p-5"
              >
                <p className="font-display text-sm font-semibold uppercase tracking-tight text-text">
                  {accent} · ambient
                </p>
                <p className="mt-2 font-mono text-xs text-text-muted">Ambient glow on.</p>
              </GlassPanel>
            ))}
          </div>
        </Section>

        {/* ── PillNav ── */}
        <Section title="PillNav" subtitle="Floating glass rail with the 7 app tabs (active tab carries underglow).">
          <PillNav
            tabs={SHOWCASE_TABS}
            activeId={activeTab}
            onChange={setActiveTab}
            ariaLabel="Showcase navigation"
          />
        </Section>

        {/* ── StatusBadge ── */}
        <Section title="StatusBadge" subtitle="All 7 variants, including the pulsing stale · refreshing state.">
          <div className="flex flex-wrap items-center gap-3">
            {STATUS_VARIANTS.map((variant) => (
              <StatusBadge key={variant} variant={variant} />
            ))}
          </div>
        </Section>

        {/* ── FlagChip ── */}
        <Section title="FlagChip" subtitle="Each flag shown active (filled hexagon + tint) and inactive (outline).">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="w-20 shrink-0 font-mono text-xs uppercase text-text-muted">
                active
              </span>
              {FLAG_LABELS.map((label) => (
                <FlagChip key={`active-${label}`} label={label} active />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="w-20 shrink-0 font-mono text-xs uppercase text-text-muted">
                inactive
              </span>
              {FLAG_LABELS.map((label) => (
                <FlagChip key={`inactive-${label}`} label={label} active={false} />
              ))}
            </div>
          </div>
        </Section>

        {/* ── MetricTile ── */}
        <Section title="MetricTile" subtitle="Neutral plus each accent tint, with optional unit/denominator.">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <MetricTile label="reports" value={26} />
            <MetricTile label="abuse score" value={0} unit="/100" accent="signal" />
            <MetricTile label="providers" value={21} unit="/26" accent="scan" />
            <MetricTile label="risk index" value={58} unit="/100" accent="amber" />
            <MetricTile label="threat score" value={94} unit="/100" accent="alert" />
          </div>
        </Section>

        {/* ── ProviderRow ── */}
        <Section title="ProviderRow" subtitle="Success, timed-out, and failed rows; last row is an interactive expand affordance.">
          <div className="space-y-2">
            {PROVIDER_STATUSES.map((status, i) => (
              <ProviderRow
                key={status}
                provider={`provider-${status}`}
                status={status}
                latencyMs={120 + i * 380}
              />
            ))}
            <ProviderRow
              provider="provider-interactive"
              status="success"
              latencyMs={88}
              expanded={expandedRow}
              onToggle={() => setExpandedRow((v) => !v)}
            />
          </div>
        </Section>

        {/* ── ConsensusCore ── */}
        <Section title="ConsensusCore" subtitle="Mid-stream (14/26), resolved clean, and resolved malicious.">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
            <div className="space-y-2">
              <p className="text-center font-mono text-xs uppercase text-text-muted">
                mid-stream · 14/26
              </p>
              <ConsensusCore
                completedProviders={MID_STREAM_PROVIDERS}
                progress={14}
                total={26}
                verdict={null}
                isStreaming
              />
            </div>
            <div className="space-y-2">
              <p className="text-center font-mono text-xs uppercase text-text-muted">
                resolved · clean
              </p>
              <ConsensusCore
                completedProviders={CLEAN_PROVIDERS}
                progress={26}
                total={26}
                verdict="clean"
                isStreaming={false}
              />
            </div>
            <div className="space-y-2">
              <p className="text-center font-mono text-xs uppercase text-text-muted">
                resolved · malicious
              </p>
              <ConsensusCore
                completedProviders={MALICIOUS_PROVIDERS}
                progress={26}
                total={26}
                verdict="malicious"
                isStreaming={false}
              />
            </div>
          </div>
        </Section>
      </div>
    </div>
  );
}
