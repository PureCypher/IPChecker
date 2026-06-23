/**
 * Normalize a latitude/longitude value from a provider response to a finite number
 * or null.
 *
 * Provider APIs are untrusted input: some return coordinates as numeric strings
 * (e.g. VPNAPI.io, IPQualityScore), and parse-based providers can produce NaN when
 * a field is missing. The `ProviderResult` type and the Fastify response schema both
 * declare these fields as `number | null`, and `fast-json-stringify` throws on a
 * string or a non-finite number — which 500s the bulk endpoint during serialization.
 *
 * Coerces valid numeric strings to numbers (preserving real coordinates) and maps
 * NaN/Infinity/empty/garbage to null. `0` is preserved (a valid coordinate).
 */
export function normalizeCoordinate(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
