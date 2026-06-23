import { GlassPanel } from '../glass/GlassPanel.js';
import { ProviderRow } from '../glass/ProviderRow.js';

interface ProviderHealth {
  name: string;
  enabled: boolean;
  healthy: boolean;
  trustRank: number;
}

interface ProviderStat {
  provider: string;
  successRate: number;
  avgLatencyMs: number;
  totalRequests: number;
  successCount: number;
  failureCount: number;
}

interface ProviderHealthTableProps {
  providers: ProviderHealth[] | undefined;
  providerStats: ProviderStat[] | undefined;
  providerStatsLoading: boolean;
  healthyCount: number;
  availableCount: number;
}

function successRateStatus(rate: number): 'success' | 'timedOut' | 'failed' {
  if (rate >= 0.9) return 'success';
  if (rate >= 0.5) return 'timedOut';
  return 'failed';
}

function ProviderPerformanceSection({ stats }: { stats: ProviderStat[] }) {
  return (
    <GlassPanel accent="scan" className="p-5">
      <h3 className="section-heading mb-4">Provider Performance (7d)</h3>
      <div className="space-y-1">
        {stats.map((stat) => {
          const pct = Math.round(stat.successRate * 100);
          return (
            <div key={stat.provider} className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <ProviderRow
                  provider={stat.provider}
                  latencyMs={stat.avgLatencyMs}
                  status={successRateStatus(stat.successRate)}
                />
              </div>
              <div className="shrink-0 flex flex-col items-end gap-0.5 pr-1">
                <span className="font-mono text-[0.75rem] text-text tabular-nums">
                  {pct}% success
                </span>
                <span className="font-mono text-[0.65rem] text-text-muted tabular-nums">
                  {stat.totalRequests} req
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </GlassPanel>
  );
}

function ProviderStatusSection({
  providers,
  healthyCount,
  availableCount,
}: {
  providers: ProviderHealth[];
  healthyCount: number;
  availableCount: number;
}) {
  return (
    <GlassPanel accent="signal" className="p-5">
      <h3 className="section-heading mb-4">
        Provider Status ({healthyCount}/{availableCount})
      </h3>
      <div className="space-y-1">
        {providers.map((provider) => (
          <div key={provider.name} className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <ProviderRow
                provider={provider.name}
                status={provider.healthy ? 'success' : 'failed'}
              />
            </div>
            <div className="shrink-0 flex items-center gap-3 pr-1">
              {/* Trust rank bars — scan accent, width by rank */}
              <div
                className="flex items-end gap-px"
                aria-label={`Trust rank ${provider.trustRank} out of 10`}
              >
                {Array.from({ length: 10 }, (_, i) => (
                  <div
                    key={i}
                    className={`w-1.5 rounded-sm ${
                      i < provider.trustRank ? 'h-3 bg-scan' : 'h-2 bg-border'
                    }`}
                  />
                ))}
              </div>
              <span className="font-mono text-[0.65rem] text-text-muted tabular-nums">
                {provider.trustRank}/10
              </span>
              <span
                className={`font-mono text-[0.65rem] uppercase tracking-wide px-1.5 py-0.5 rounded-pill border ${
                  provider.enabled
                    ? 'border-signal/30 text-signal bg-signal/10'
                    : 'border-border text-text-muted bg-glass/40'
                }`}
              >
                {provider.enabled ? 'on' : 'off'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </GlassPanel>
  );
}

export function ProviderHealthTable({
  providers,
  providerStats,
  providerStatsLoading,
  healthyCount,
  availableCount,
}: ProviderHealthTableProps) {
  return (
    <div className="space-y-6">
      {providerStatsLoading ? (
        <GlassPanel accent="scan" className="p-5">
          <h3 className="section-heading mb-4">Provider Performance (7d)</h3>
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-glass/40 rounded-panel animate-pulse" />
            ))}
          </div>
        </GlassPanel>
      ) : providerStats && providerStats.length > 0 ? (
        <ProviderPerformanceSection stats={providerStats} />
      ) : null}

      {providers && providers.length > 0 && (
        <ProviderStatusSection
          providers={providers}
          healthyCount={healthyCount}
          availableCount={availableCount}
        />
      )}
    </div>
  );
}
