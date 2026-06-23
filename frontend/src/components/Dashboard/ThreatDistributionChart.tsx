import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { GlassPanel } from '../glass/GlassPanel.js';
import { chartTheme, threatColor } from '../../lib/chart-theme.js';

interface ThreatDistribution {
  high: number;
  medium: number;
  low: number;
  unknown: number;
}

interface ThreatDistributionChartProps {
  data: ThreatDistribution | undefined;
  isLoading: boolean;
}

interface ThreatChartEntry {
  name: 'high' | 'medium' | 'low' | 'unknown';
  count: number;
}

function buildChartData(data: ThreatDistribution): ThreatChartEntry[] {
  return [
    { name: 'high', count: data.high },
    { name: 'medium', count: data.medium },
    { name: 'low', count: data.low },
    { name: 'unknown', count: data.unknown },
  ];
}

function LoadingState() {
  return (
    <div className="h-64 flex items-center justify-center">
      <div className="flex flex-col items-center space-y-2">
        <div
          className="w-8 h-8 border-2 border-scan border-t-transparent rounded-full animate-spin"
          role="status"
          aria-label="Loading threat data"
        />
        <span className="text-sm text-text-muted">Loading threat data…</span>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="h-64 flex items-center justify-center">
      <div className="text-center">
        <svg
          className="w-12 h-12 text-text-muted mx-auto mb-3"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
          />
        </svg>
        <p className="text-text-muted text-sm">No threat data yet</p>
        <p className="text-text-muted text-xs mt-1">Threat distribution appears after lookups</p>
      </div>
    </div>
  );
}

export function ThreatDistributionChart({ data, isLoading }: ThreatDistributionChartProps) {
  const hasData =
    data && (data.high > 0 || data.medium > 0 || data.low > 0 || data.unknown > 0);
  const chartData = data ? buildChartData(data) : [];

  return (
    <GlassPanel accent="alert" className="p-5">
      <h3 className="section-heading mb-4">Threat Distribution</h3>
      {isLoading ? (
        <LoadingState />
      ) : !hasData ? (
        <EmptyState />
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical">
              <XAxis
                type="number"
                stroke={chartTheme.axis}
                tick={{ fill: chartTheme.axis, fontSize: 10 }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="name"
                stroke={chartTheme.axis}
                tick={{ fill: chartTheme.axis, fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                width={70}
                tickFormatter={(value: string) =>
                  value.charAt(0).toUpperCase() + value.slice(1)
                }
              />
              <Tooltip
                contentStyle={{
                  background: chartTheme.tooltipBg,
                  border: `1px solid ${chartTheme.tooltipBorder}`,
                  borderRadius: '8px',
                }}
                labelStyle={{ color: chartTheme.textMuted }}
                itemStyle={{ color: chartTheme.text }}
              />
              <Bar dataKey="count" name="IP Records" radius={[0, 4, 4, 0]}>
                {chartData.map((entry) => (
                  <Cell key={entry.name} fill={threatColor[entry.name]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </GlassPanel>
  );
}
