import type { Location } from '@ipintel/shared';

/**
 * A coordinates pair is safe to render only when both lat and lon are finite numbers.
 *
 * The shared `Location` type declares `coordinates.lat`/`lon` as non-nullable numbers,
 * but cached/legacy records (written before the backend coordinate guards existed) can
 * still carry `null`. Never trust external data — validate at the rendering boundary so
 * map components never call `.toFixed()` on a null coordinate.
 *
 * Uses `Number.isFinite` rather than a truthiness check so the valid `0,0` point
 * (equator / prime meridian) is treated as renderable.
 */
export function hasRenderableCoordinates(
  location?: Location
): location is Location & { coordinates: { lat: number; lon: number } } {
  const c = location?.coordinates;
  return c != null && Number.isFinite(c.lat) && Number.isFinite(c.lon);
}
