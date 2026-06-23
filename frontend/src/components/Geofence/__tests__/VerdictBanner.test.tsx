import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VerdictBanner } from '../VerdictBanner';
import type { GeofenceVerdict } from '@ipintel/shared';

const verdictGeofenced: GeofenceVerdict = {
  verdict: 'geofenced',
  reason: 'de differs',
  divergencePerRegion: { de: ['redirect'] },
  torBlockedRegions: [],
};

const verdictClean: GeofenceVerdict = {
  verdict: 'not_geofenced',
  reason: 'all match',
  divergencePerRegion: { us: [], gb: [] },
  torBlockedRegions: [],
};

describe('VerdictBanner', () => {
  it('renders nothing when no verdict and not streaming', () => {
    const { container } = render(<VerdictBanner verdict={null} isStreaming={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders running state while streaming', () => {
    render(<VerdictBanner verdict={null} isStreaming={true} />);
    expect(screen.getByText(/running/i)).toBeInTheDocument();
  });

  it('renders the geofenced label and reason', () => {
    render(<VerdictBanner verdict={verdictGeofenced} isStreaming={false} />);
    expect(screen.getByText('Geofenced')).toBeInTheDocument();
    expect(screen.getByText('de differs')).toBeInTheDocument();
  });

  it('renders the not-geofenced label', () => {
    render(<VerdictBanner verdict={verdictClean} isStreaming={false} />);
    expect(screen.getByText('Not geofenced')).toBeInTheDocument();
  });
});
