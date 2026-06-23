import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ConsensusCore } from '../ConsensusCore';

describe('ConsensusCore', () => {
  it('renders a progress summary while streaming with no verdict yet', () => {
    render(
      <ConsensusCore
        completedProviders={[
          { name: 'AbuseIPDB', success: true },
          { name: 'ProxyCheck', success: true },
        ]}
        progress={2}
        total={26}
        verdict={null}
        isStreaming={true}
      />
    );

    const core = screen.getByRole('img');
    expect(core).toHaveAttribute('data-verdict', 'pending');
    expect(core).toHaveAttribute(
      'aria-label',
      expect.stringContaining('2 of 26 providers reported')
    );
  });

  it('renders the verdict word and applies the verdict color when resolved', () => {
    render(
      <ConsensusCore
        completedProviders={[]}
        progress={26}
        total={26}
        verdict="malicious"
        isStreaming={false}
      />
    );

    const word = screen.getByText('MALICIOUS');
    expect(word).toHaveClass('text-alert');
    expect(screen.getByRole('img')).toHaveAttribute('data-verdict', 'malicious');
  });
});
