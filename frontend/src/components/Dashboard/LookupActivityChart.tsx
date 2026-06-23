import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { GlassPanel } from '../glass/GlassPanel.js';
import { chartTheme } from '../../lib/chart-theme.js';

interface ActivityDataPoint {
  hour: string;
  lookups: number;
  cached: number;
}

interface LookupActivityChartProps {
  data: ActivityDataPoint[];
  isLoading: boolean;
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
            d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
          />
        </svg>
        <p className="text-text-muted text-sm">No lookup data yet</p>
        <p className="text-text-muted text-xs mt-1">Perform an IP lookup to see activity here</p>
      </div>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="h-64 flex items-center justify-center">
      <div className="flex flex-col items-center space-y-2">
        <div
          className="w-8 h-8 border-2 border-scan border-t-transparent rounded-full animate-spin"
          role="status"
          aria-label="Loading activity data"
        />
        <span className="text-sm text-text-muted">Loading activity data…</span>
      </div>
    </div>
  );
}

export function LookupActivityChart({ data, isLoading }: LookupActivityChartProps) {
  const hasData = data.some((d) => d.lookups > 0);

  return (
    <GlassPanel accent="scan" className="p-5">
      <h3 className="section-heading mb-4">Lookup Activity (24h)</h3>
      {isLoading ? (
        <LoadingState />
      ) : !hasData ? (
        <EmptyState />
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data}>
              <defs>
                <linearGradient id="gradLookups" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={chartTheme.scan} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={chartTheme.scan} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gradCached" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={chartTheme.signal} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={chartTheme.signal} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="hour"
                stroke={chartTheme.axis}
                tick={{ fill: chartTheme.axis, fontSize: 10 }}
                tickLine={false}
              />
              <YAxis
                stroke={chartTheme.axis}
                tick={{ fill: chartTheme.axis, fontSize: 10 }}
                tickLine={false}
                axisLine={false}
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
              <Area
                type="monotone"
                dataKey="lookups"
                stroke={chartTheme.scan}
                fillOpacity={1}
                fill="url(#gradLookups)"
                name="Total Lookups"
              />
              <Area
                type="monotone"
                dataKey="cached"
                stroke={chartTheme.signal}
                fillOpacity={1}
                fill="url(#gradCached)"
                name="Cache Hits"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </GlassPanel>
  );
}
