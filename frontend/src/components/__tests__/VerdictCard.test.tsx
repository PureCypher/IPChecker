import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import type { CorrelatedIpRecord } from '@ipintel/shared';
import { VerdictCard } from '../VerdictCard';

/** Minimal valid CorrelatedIpRecord factory — only the fields VerdictCard reads. */
function makeRecord(overrides: Partial<CorrelatedIpRecord> = {}): CorrelatedIpRecord {
  const base = {
    ip: '8.8.8.8',
    asn: 'AS15169',
    org: 'Google LLC',
    location: { country: 'US', region: 'California', city: 'Mountain View' },
    flags: { isVpn: false, isProxy: false, isTor: false },
    threat: { riskLevel: 'low' as const, abuseScore: 0 },
    metadata: {
      source: 'live' as const,
      providers: [
        { provider: 'AbuseIPDB', success: true, latencyMs: 120 },
        { provider: 'ProxyCheck', success: true, latencyMs: 88 },
      ],
      providersQueried: 26,
      providersSucceeded: 24,
      ttlSeconds: 2592000,
      createdAt: '2026-06-23T00:00:00.000Z',
      updatedAt: '2026-06-23T00:00:00.000Z',
      expiresAt: '2026-07-23T00:00:00.000Z',
    },
  } as unknown as CorrelatedIpRecord;

  return { ...base, ...overrides } as CorrelatedIpRecord;
}

describe('VerdictCard', () => {
  it('renders the live consensus core in count mode while streaming with no result', () => {
    render(
      <VerdictCard
        result={null}
        progress={3}
        total={26}
        completedProviders={[
          { name: 'AbuseIPDB', success: true },
          { name: 'ProxyCheck', success: true },
          { name: 'IPInfo', success: true },
        ]}
        isStreaming
        fromCache={false}
      />
    );

    const core = screen.getByRole('img');
    expect(core).toHaveAttribute('data-verdict', 'pending');
    expect(core).toHaveAttribute('data-streaming', 'true');
    expect(
      screen.getByText((text) => text.includes('3/26'))
    ).toBeInTheDocument();
  });

  it('resolves a clean verdict and shows the IP, source badge, and C4 line', () => {
    render(
      <VerdictCard
        result={makeRecord()}
        progress={26}
        total={26}
        completedProviders={[]}
        isStreaming={false}
        fromCache={false}
      />
    );

    expect(screen.getByText('8.8.8.8')).toBeInTheDocument();
    expect(screen.getByText('CLEAN')).toBeInTheDocument();
    // Source badge — live.
    expect(screen.getByText('live')).toBeInTheDocument();
    // C4: 26 queried, 24 succeeded → 2 unavailable, verdict from 24 sources.
    expect(
      screen.getByText((text) =>
        text.includes('2 of 26 providers unavailable') &&
        text.includes('verdict from 24 sources')
      )
    ).toBeInTheDocument();
  });

  it('resolves malicious for high-risk records and tints the panel alert', () => {
    const { container } = render(
      <VerdictCard
        result={makeRecord({
          threat: { riskLevel: 'high', abuseScore: 94 },
        } as Partial<CorrelatedIpRecord>)}
        progress={26}
        total={26}
        completedProviders={[]}
        isStreaming={false}
        fromCache={false}
      />
    );

    expect(screen.getByText('MALICIOUS')).toBeInTheDocument();
    expect(container.querySelector('[data-accent="alert"]')).not.toBeNull();
  });

  it('applies the C2 card-level re-scan treatment when the source is stale', () => {
    const { container } = render(
      <VerdictCard
        result={makeRecord({
          metadata: {
            source: 'stale',
            providers: [],
            providersQueried: 26,
            providersSucceeded: 26,
            ttlSeconds: 2592000,
            createdAt: '2026-06-23T00:00:00.000Z',
            updatedAt: '2026-06-23T00:00:00.000Z',
            expiresAt: '2026-07-23T00:00:00.000Z',
          },
        } as unknown as Partial<CorrelatedIpRecord>)}
        progress={26}
        total={26}
        completedProviders={[]}
        isStreaming={false}
        fromCache={false}
      />
    );

    // Card-level affordance — not just the badge.
    const panel = container.querySelector('[data-stale="true"]');
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain('rgb(var(--amber)/0.4)');
    // The re-scan caption signals refreshing in text (colorblind/reduced-motion safe).
    expect(screen.getByText('Re-scanning…')).toBeInTheDocument();
    // The shimmer bar carries the motion-gated animate-shimmer utility.
    expect(container.querySelector('.animate-shimmer')).not.toBeNull();
  });

  it('keeps the alert glow dominant on a malicious stale card', () => {
    const { container } = render(
      <VerdictCard
        result={makeRecord({
          threat: { riskLevel: 'high', abuseScore: 94 },
          metadata: {
            source: 'stale',
            providers: [],
            providersQueried: 26,
            providersSucceeded: 26,
            ttlSeconds: 2592000,
            createdAt: '2026-06-23T00:00:00.000Z',
            updatedAt: '2026-06-23T00:00:00.000Z',
            expiresAt: '2026-07-23T00:00:00.000Z',
          },
        } as unknown as Partial<CorrelatedIpRecord>)}
        progress={26}
        total={26}
        completedProviders={[]}
        isStreaming={false}
        fromCache={false}
      />
    );

    const panel = container.querySelector('[data-stale="true"]');
    expect(panel).not.toBeNull();
    // Alert accent retained; amber glow not layered over the malicious signal.
    expect(container.querySelector('[data-accent="alert"]')).not.toBeNull();
    expect(panel?.className).not.toContain('rgb(var(--amber)/0.4)');
  });

  it('renders a placeholder when there is no result and no streaming (error/idle state)', () => {
    render(
      <VerdictCard
        result={null}
        progress={0}
        total={0}
        completedProviders={[]}
        isStreaming={false}
        fromCache={false}
      />
    );

    // No IP, no verdict word — the core shows pending and the IP placeholder is present.
    expect(screen.getByRole('img')).toHaveAttribute('data-verdict', 'pending');
    expect(screen.queryByText('CLEAN')).toBeNull();
    expect(screen.queryByText('MALICIOUS')).toBeNull();
  });
});
