import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { MetricTile } from '../MetricTile';

describe('MetricTile', () => {
  it('renders the label, value, and unit', () => {
    render(<MetricTile label="abuse score" value={0} unit="/100" />);

    expect(screen.getByText('abuse score')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('/100')).toBeInTheDocument();
  });

  it('applies the accent color class to the value when accent is provided', () => {
    render(<MetricTile label="providers reporting" value="21" accent="signal" />);

    expect(screen.getByText('21')).toHaveClass('text-signal');
  });
});
