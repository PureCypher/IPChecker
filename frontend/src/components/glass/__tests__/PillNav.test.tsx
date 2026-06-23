import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PillNav, type PillNavTab } from '../PillNav';

describe('PillNav', () => {
  const tabs: PillNavTab[] = [
    { id: 'lookup', label: 'IP Lookup' },
    { id: 'bulk', label: 'Bulk Lookup' },
    { id: 'dashboard', label: 'Dashboard' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('marks the active tab with aria-current="page" and roving tabindex', () => {
    render(<PillNav tabs={tabs} activeId="bulk" onChange={vi.fn()} />);

    const active = screen.getByRole('tab', { name: 'Bulk Lookup' });
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(active).toHaveAttribute('aria-selected', 'true');
    expect(active).toHaveAttribute('tabindex', '0');

    const inactive = screen.getByRole('tab', { name: 'IP Lookup' });
    expect(inactive).not.toHaveAttribute('aria-current');
    expect(inactive).toHaveAttribute('tabindex', '-1');
  });

  it('moves selection with ArrowRight (roving keyboard nav)', () => {
    const onChange = vi.fn();
    render(<PillNav tabs={tabs} activeId="lookup" onChange={onChange} />);

    fireEvent.keyDown(screen.getByRole('tab', { name: 'IP Lookup' }), { key: 'ArrowRight' });

    expect(onChange).toHaveBeenCalledWith('bulk');
  });
});
