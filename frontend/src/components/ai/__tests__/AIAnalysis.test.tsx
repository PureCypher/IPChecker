import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { LLMAnalysis } from '@ipintel/shared';
import { AIAnalysis } from '../../AIAnalysis';

const baseAnalysis: LLMAnalysis = {
  summary: 'Aggregated threat summary for the IP.',
  riskAssessment: 'Elevated risk based on correlated signals.',
  recommendations: ['Block at the edge firewall', 'Monitor for lateral movement'],
  threatIndicators: ['scanner', 'bruteforce'],
  confidence: 92,
  analysisTimestamp: '2026-06-23T12:00:00.000Z',
  modelUsed: 'test-model-v1',
};

describe('AIAnalysis', () => {
  it('renders the header, summary, risk, recommendations and footer (always-present sections)', () => {
    render(<AIAnalysis analysis={baseAnalysis} />);

    expect(screen.getByText('AI Threat Analysis')).toBeInTheDocument();
    expect(screen.getByText('Powered by test-model-v1')).toBeInTheDocument();
    expect(screen.getByText('92% confidence')).toBeInTheDocument();
    expect(screen.getByText('Aggregated threat summary for the IP.')).toBeInTheDocument();
    expect(screen.getByText('Elevated risk based on correlated signals.')).toBeInTheDocument();
    expect(screen.getByText('Block at the edge firewall')).toBeInTheDocument();
    expect(screen.getByText(/Analysis generated:/)).toBeInTheDocument();
  });

  it('renders the verdict badge and tints the first BLOCK recommendation in alert', () => {
    render(<AIAnalysis analysis={{ ...baseAnalysis, verdict: 'BLOCK' }} />);

    const badge = screen.getByText('BLOCK');
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain('text-alert');
  });

  it('renders enriched threat-intel sections when present', () => {
    render(
      <AIAnalysis
        analysis={{
          ...baseAnalysis,
          vulnerabilities: [
            { cve: 'CVE-2024-1234', severity: 'critical', description: 'RCE in service' },
          ],
          mitreAttackTechniques: ['T1110 Brute Force'],
          indicatorDetails: [
            { indicator: 'tor-exit', category: 'anonymizer', severity: 'high' },
          ],
        }}
      />
    );

    const cve = screen.getByText('CVE-2024-1234');
    expect(cve).toHaveAttribute('href', 'https://nvd.nist.gov/vuln/detail/CVE-2024-1234');
    expect(screen.getByText('T1110 Brute Force')).toHaveAttribute(
      'href',
      'https://attack.mitre.org/techniques/T1110/'
    );
    expect(screen.getByText('tor-exit')).toBeInTheDocument();
  });

  it('falls back to plain threat indicators when no indicatorDetails are supplied', () => {
    render(<AIAnalysis analysis={baseAnalysis} />);
    expect(screen.getByText('scanner')).toBeInTheDocument();
    expect(screen.getByText('bruteforce')).toBeInTheDocument();
  });
});
