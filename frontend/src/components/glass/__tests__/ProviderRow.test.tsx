import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { ProviderRow } from '../ProviderRow';

describe('ProviderRow', () => {
  it('renders the provider name and latency in mono', () => {
    render(<ProviderRow provider="proxycheck" latencyMs={142} status="success" />);

    expect(screen.getByText('proxycheck')).toBeInTheDocument();
    expect(screen.getByText('142ms')).toBeInTheDocument();
  });

  it('distinguishes timedOut from failed via a textual status label, not color alone', () => {
    const { rerender } = render(
      <ProviderRow provider="ipqs" status="timedOut" latencyMs={5000} />
    );
    expect(screen.getByText('TIMEOUT')).toBeInTheDocument();

    rerender(<ProviderRow provider="ipqs" status="failed" />);
    expect(screen.getByText('FAILED')).toBeInTheDocument();
    expect(screen.queryByText('TIMEOUT')).not.toBeInTheDocument();
  });

  it('exposes an expand affordance with aria-expanded when onToggle is provided', async () => {
    const onToggle = vi.fn();
    render(
      <ProviderRow provider="abuseipdb" status="success" onToggle={onToggle} expanded={false} />
    );

    const button = screen.getByRole('button', { expanded: false });
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
