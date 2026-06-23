import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import type { CorrelatedIpRecord } from '@ipintel/shared';
import { VerdictCard } from '../../VerdictCard';

function makeRecord(overrides: Partial<CorrelatedIpRecord> = {}): CorrelatedIpRecord {
  const base: CorrelatedIpRecord = {
    ip: '8.8.8.8',
    location: {},
    flags: {},
    threat: {},
    metadata: {
      source: 'live',
      providers: [],
      providersQueried: 26,
      providersSucceeded: 24,
      ttlSeconds: 2592000,
      createdAt: '2026-06-23T00:00:00.000Z',
      updatedAt: '2026-06-23T00:00:00.000Z',
      expiresAt: '2026-07-23T00:00:00.000Z',
    },
  } as CorrelatedIpRecord;
  return { ...base, ...overrides };
}

describe('VerdictCard', () => {
  it('shows the live progress count while streaming with no verdict', () => {
    render(
      <VerdictCard
        result={null}
        progress={3}
        total={26}
        completedProviders={[{ name: 'A', success: true }]}
        isStreaming={true}
        fromCache={false}
      />
    );

    expect(screen.getByRole('img')).toHaveAttribute('data-verdict', 'pending');
    expect(screen.getByText('3/26 providers reported')).toBeInTheDocument();
  });

  it('resolves a clean verdict and shows the IP once streaming finishes', () => {
    render(
      <VerdictCard
        result={makeRecord({ threat: { riskLevel: 'low' } } as Partial<CorrelatedIpRecord>)}
        progress={26}
        total={26}
        completedProviders={[]}
        isStreaming={false}
        fromCache={false}
      />
    );

    expect(screen.getByText('CLEAN')).toBeInTheDocument();
    expect(screen.getByText('8.8.8.8')).toBeInTheDocument();
  });

  it('derives malicious from high risk and shows the unavailable line', () => {
    render(
      <VerdictCard
        result={makeRecord({ threat: { riskLevel: 'high' } } as Partial<CorrelatedIpRecord>)}
        progress={26}
        total={26}
        completedProviders={[]}
        isStreaming={false}
        fromCache={false}
      />
    );

    expect(screen.getByText('MALICIOUS')).toBeInTheDocument();
    expect(screen.getByText(/2 of 26 providers unavailable/)).toBeInTheDocument();
  });

  it('prefers the cache source badge when fromCache is set', () => {
    render(
      <VerdictCard
        result={makeRecord()}
        progress={26}
        total={26}
        completedProviders={[]}
        isStreaming={false}
        fromCache={true}
      />
    );

    expect(screen.getByText('cache')).toBeInTheDocument();
  });
});
