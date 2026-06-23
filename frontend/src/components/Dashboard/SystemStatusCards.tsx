import { GlassPanel } from '../glass/GlassPanel.js';
import { StatusBadge } from '../glass/StatusBadge.js';
import type { StatusVariant } from '../glass/StatusBadge.js';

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

interface SystemStatusCardsProps {
  health: SystemHealth | undefined;
}

function systemStatusVariant(status: string | undefined): StatusVariant {
  switch (status) {
    case 'healthy':
      return 'live';
    case 'degraded':
      return 'risk-medium';
    case 'unhealthy':
      return 'risk-high';
    default:
      return 'db';
  }
}

function serviceStatusVariant(status: 'up' | 'down' | undefined): StatusVariant {
  return status === 'up' ? 'live' : 'risk-high';
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function SystemStatusCards({ health }: SystemStatusCardsProps) {
  const sysVariant = systemStatusVariant(health?.status);
  const redisVariant = serviceStatusVariant(health?.services?.redis?.status);
  const postgresVariant = serviceStatusVariant(health?.services?.postgres?.status);
  const llmVariant = serviceStatusVariant(health?.services?.llm?.status);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* Overall system status */}
      <GlassPanel accent={sysVariant === 'live' ? 'signal' : sysVariant === 'risk-medium' ? 'amber' : 'alert'} className="p-4 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[0.75rem] uppercase tracking-wide text-text-muted">
            System Status
          </span>
          <StatusBadge variant={sysVariant} />
        </div>
        <span className="font-display text-2xl text-text">
          {health?.status?.toUpperCase() ?? 'UNKNOWN'}
        </span>
        <span className="font-mono text-[0.7rem] text-text-muted">
          Uptime: {health?.uptime ? formatUptime(health.uptime) : 'N/A'}
        </span>
      </GlassPanel>

      {/* Redis */}
      <GlassPanel accent={redisVariant === 'live' ? 'signal' : 'alert'} className="p-4 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[0.75rem] uppercase tracking-wide text-text-muted">
            Redis Cache
          </span>
          <StatusBadge variant={redisVariant} label={health?.services?.redis?.status?.toUpperCase() ?? 'DOWN'} />
        </div>
        <span className="font-display text-2xl text-text">
          {health?.services?.redis?.latencyMs != null
            ? `${health.services.redis.latencyMs}ms`
            : 'N/A'}
        </span>
        <span className="font-mono text-[0.7rem] text-text-muted">Latency</span>
      </GlassPanel>

      {/* PostgreSQL */}
      <GlassPanel accent={postgresVariant === 'live' ? 'signal' : 'alert'} className="p-4 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[0.75rem] uppercase tracking-wide text-text-muted">
            PostgreSQL
          </span>
          <StatusBadge variant={postgresVariant} label={health?.services?.postgres?.status?.toUpperCase() ?? 'DOWN'} />
        </div>
        <span className="font-display text-2xl text-text">
          {health?.services?.postgres?.latencyMs != null
            ? `${health.services.postgres.latencyMs}ms`
            : 'N/A'}
        </span>
        <span className="font-mono text-[0.7rem] text-text-muted">Latency</span>
      </GlassPanel>

      {/* AI Model */}
      <GlassPanel accent={llmVariant === 'live' ? 'signal' : 'scan'} className="p-4 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[0.75rem] uppercase tracking-wide text-text-muted">
            AI Model
          </span>
          <StatusBadge
            variant={health?.services?.llm ? llmVariant : 'db'}
            label={health?.services?.llm?.status?.toUpperCase() ?? 'N/A'}
          />
        </div>
        <span className="font-display text-lg text-text truncate">
          {health?.services?.llm?.model ?? 'Not configured'}
        </span>
        <span className="font-mono text-[0.7rem] text-text-muted">
          {health?.services?.llm?.latencyMs != null
            ? `${health.services.llm.latencyMs}ms latency`
            : 'Ollama'}
        </span>
      </GlassPanel>
    </div>
  );
}
