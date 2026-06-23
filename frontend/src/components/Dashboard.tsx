import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { GlassPanel } from './glass/GlassPanel.js';
import { MetricTile } from './glass/MetricTile.js';
import { SystemStatusCards } from './Dashboard/SystemStatusCards.js';
import { LookupActivityChart } from './Dashboard/LookupActivityChart.js';
import { ThreatDistributionChart } from './Dashboard/ThreatDistributionChart.js';
import { ProviderHealthTable } from './Dashboard/ProviderHealthTable.js';

interface SystemHealth {
  status: 'healthy' | 'degraded' | 'unhealthy';
  version: string;
  uptime: number;
  timestamp: string;
  services: {
    redis: { status: 'up' | 'down'; latencyMs?: number };
    postgres: { status: 'up' | 'down'; latencyMs?: number };
    providers: { available: number; healthy: number };
    llm?: { status: 'up' | 'down'; model: string; latencyMs?: number };
  };
}

interface ProviderHealth {
  name: string;
  enabled: boolean;
  healthy: boolean;
  trustRank: number;
}

interface ActivityDataPoint {
  hour: string;
  lookups: number;
  cached: number;
}

interface ThreatDistribution {
  high: number;
  medium: number;
  low: number;
  unknown: number;
}

interface ProviderStat {
  provider: string;
  successRate: number;
  avgLatencyMs: number;
  totalRequests: number;
  successCount: number;
  failureCount: number;
}

export function Dashboard() {
  const { data: health, isLoading: healthLoading } = useQuery<SystemHealth>({
    queryKey: ['health'],
    queryFn: async () => {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error('Failed to fetch health');
      return res.json();
    },
    refetchInterval: 30000,
  });

  const { data: providers, isLoading: providersLoading } = useQuery<ProviderHealth[]>({
    queryKey: ['providers'],
    queryFn: async () => {
      const res = await fetch('/api/v1/providers');
      if (!res.ok) throw new Error('Failed to fetch providers');
      return res.json();
    },
    refetchInterval: 60000,
  });

  const { data: activityData, isLoading: activityLoading } = useQuery<ActivityDataPoint[]>({
    queryKey: ['stats', 'activity'],
    queryFn: () => apiClient.getActivityStats(),
    refetchInterval: 60000,
  });

  const { data: threatData, isLoading: threatLoading } = useQuery<ThreatDistribution>({
    queryKey: ['stats', 'threats'],
    queryFn: () => apiClient.getThreatDistribution(),
    refetchInterval: 60000,
  });

  const { data: providerStats, isLoading: providerStatsLoading } = useQuery<ProviderStat[]>({
    queryKey: ['stats', 'providers'],
    queryFn: () => apiClient.getProviderStats(),
    refetchInterval: 60000,
  });

  if (healthLoading || providersLoading) {
    return (
      <GlassPanel accent="scan" className="p-6">
        <div className="h-64 bg-glass/20 rounded-panel animate-pulse" />
      </GlassPanel>
    );
  }

  const totalProviders = health?.services?.providers?.available ?? 0;
  const healthyProviders = health?.services?.providers?.healthy ?? 0;

  return (
    <div className="space-y-6">
      {/* System status metric cards */}
      <SystemStatusCards health={health} />

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <LookupActivityChart data={activityData ?? []} isLoading={activityLoading} />
        <ThreatDistributionChart data={threatData} isLoading={threatLoading} />
      </div>

      {/* Provider health + performance */}
      <ProviderHealthTable
        providers={providers}
        providerStats={providerStats}
        providerStatsLoading={providerStatsLoading}
        healthyCount={healthyProviders}
        availableCount={totalProviders}
      />

      {/* System information metric tiles */}
      <GlassPanel accent="scan" className="p-5">
        <h3 className="section-heading mb-4">System Information</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetricTile
            label="Total Providers"
            value={totalProviders}
            accent="scan"
          />
          <MetricTile
            label="Healthy Providers"
            value={healthyProviders}
            accent="signal"
          />
          <MetricTile
            label="Version"
            value={`v${health?.version ?? '2.0.0'}`}
            accent="amber"
          />
          <MetricTile
            label="AI Analysis"
            value={health?.services?.llm?.status === 'up' ? 'Active' : 'Inactive'}
            accent={health?.services?.llm?.status === 'up' ? 'signal' : 'alert'}
          />
        </div>
      </GlassPanel>
    </div>
  );
}
