import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusBadge } from '../StatusBadge';

describe('StatusBadge', () => {
  it('renders the default label for the stale variant (contract C2)', () => {
    render(<StatusBadge variant="stale" />);
    const badge = screen.getByRole('status');
    expect(badge).toHaveTextContent('stale · refreshing');
    expect(badge).toHaveAttribute('data-variant', 'stale');
  });

  it('renders a label override in place of the variant default', () => {
    render(<StatusBadge variant="live" label="monitoring" />);
    expect(screen.getByRole('status')).toHaveTextContent('monitoring');
  });

  it('applies the alert color token for the high-risk variant', () => {
    render(<StatusBadge variant="risk-high" />);
    expect(screen.getByRole('status')).toHaveClass('text-alert');
  });
});
