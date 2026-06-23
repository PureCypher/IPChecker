import { useSystemHealth } from '@/hooks/useIpLookup';
import { StatusBadge } from './glass/StatusBadge.js';
import type { StatusVariant } from './glass/StatusBadge.js';

function systemStatusVariant(status?: string): StatusVariant {
  switch (status) {
    case 'healthy':
      return 'risk-low';
    case 'degraded':
      return 'risk-medium';
    case 'unhealthy':
      return 'risk-high';
    default:
      return 'db';
  }
}

export function Header() {
  const { data: health } = useSystemHealth();

  return (
    <header className="glass sticky top-0 z-30 rounded-none border-x-0 border-t-0">
      <div className="container mx-auto px-4 py-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-signal/10 ring-1 ring-inset ring-signal/30">
                <svg
                  className="h-5 w-5 text-signal"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                  />
                </svg>
              </div>
              <div className="font-display text-2xl font-semibold tracking-tight text-text">
                IP Intelligence
              </div>
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              <span aria-hidden="true" className="text-border">
                |
              </span>
              <StatusBadge variant="cache" label="AI-Powered" />
            </div>
          </div>

          <div className="flex items-center gap-4">
            {health && (
              <>
                {health.services?.providers && (
                  <div className="hidden md:flex">
                    <StatusBadge
                      variant={health.services.providers.healthy > 0 ? 'risk-low' : 'risk-high'}
                      label={`${health.services.providers.healthy}/${health.services.providers.available} providers`}
                    />
                  </div>
                )}
                <StatusBadge
                  variant={systemStatusVariant(health.status)}
                  label={health.status}
                />
                <a
                  href="/api/docs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-pill border border-border px-3 py-1 font-display text-xs text-text-muted transition-colors hover:border-signal/30 hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:ring-offset-void"
                >
                  API Docs
                </a>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
