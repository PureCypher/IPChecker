import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { createRef } from 'react';
import { GlassPanel } from '../GlassPanel';

describe('GlassPanel', () => {
  it('renders children inside a frosted glass surface', () => {
    render(<GlassPanel>Consensus core</GlassPanel>);

    const child = screen.getByText('Consensus core');
    const panel = child.closest('div');

    expect(panel).not.toBeNull();
    expect(panel?.className).toContain('glass');
  });

  it('applies the requested accent tint via data attribute and edge classes', () => {
    render(<GlassPanel accent="alert">malicious</GlassPanel>);

    const panel = screen.getByText('malicious').closest('div');

    expect(panel?.getAttribute('data-accent')).toBe('alert');
    expect(panel?.className).toContain('border-alert/15');
  });

  it('forwards a ref to the underlying div', () => {
    const ref = createRef<HTMLDivElement>();
    render(<GlassPanel ref={ref}>ref target</GlassPanel>);

    expect(ref.current).toBeInstanceOf(HTMLDivElement);
  });
});
