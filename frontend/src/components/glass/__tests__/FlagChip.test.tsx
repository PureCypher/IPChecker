import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { FlagChip } from '../FlagChip';

describe('FlagChip', () => {
  it('renders the label text', () => {
    render(<FlagChip label="VPN" active={false} />);

    expect(screen.getByText('VPN')).toBeInTheDocument();
  });

  it('exposes active state via aria-pressed when interactive', () => {
    render(<FlagChip label="Tor" active onToggle={vi.fn()} />);

    const chip = screen.getByRole('button', { name: 'Tor active' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders a non-interactive img chip with an accessible label when no handler is given', () => {
    render(<FlagChip label="Hosting" active={false} />);

    const chip = screen.getByRole('img', { name: 'Hosting inactive' });
    expect(chip).toHaveAttribute('aria-label', 'Hosting inactive');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('invokes onToggle with the label when activated', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(<FlagChip label="Proxy" active={false} onToggle={onToggle} />);

    await user.click(screen.getByRole('button', { name: 'Proxy inactive' }));

    expect(onToggle).toHaveBeenCalledWith('Proxy');
  });
});
