import { describe, it, expect } from 'vitest';
import type { Location } from '@ipintel/shared';
import { hasRenderableCoordinates } from '../coordinates.js';

describe('hasRenderableCoordinates', () => {
  it('returns true for finite lat/lon', () => {
    const location = { coordinates: { lat: 37.386, lon: -122.084 } } as Location;
    expect(hasRenderableCoordinates(location)).toBe(true);
  });

  it('returns false when location or coordinates is absent', () => {
    expect(hasRenderableCoordinates(undefined)).toBe(false);
    expect(hasRenderableCoordinates({} as Location)).toBe(false);
  });

  it('returns false when lat/lon are null (stale/legacy cached data)', () => {
    // The Location type declares lat/lon as numbers, but cached records written
    // before the backend coordinate guards existed can carry null. This is the
    // shape that crashed MapView with "Cannot read properties of null (toFixed)".
    const bothNull = { coordinates: { lat: null, lon: null } } as unknown as Location;
    const latNull = { coordinates: { lat: null, lon: -122.084 } } as unknown as Location;
    expect(hasRenderableCoordinates(bothNull)).toBe(false);
    expect(hasRenderableCoordinates(latNull)).toBe(false);
  });

  it('returns false for NaN coordinates', () => {
    const nan = { coordinates: { lat: NaN, lon: 0 } } as Location;
    expect(hasRenderableCoordinates(nan)).toBe(false);
  });

  it('treats 0,0 as renderable (valid point — not falsy)', () => {
    const origin = { coordinates: { lat: 0, lon: 0 } } as Location;
    expect(hasRenderableCoordinates(origin)).toBe(true);
  });
});
