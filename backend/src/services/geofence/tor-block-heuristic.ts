/**
 * Heuristic detection of Tor-block / bot-protection pages.
 * Used to exclude regions from the geofence verdict so we don't mislabel
 * Tor blocks as geographic blocks.
 */
const BLOCK_BODY_PATTERNS = [
  /attention required.*cloudflare/i,
  /cf-error-details/i,
  /please complete the security check/i,
  /please verify you are a human/i,
  /hcaptcha\.com/i,
  /just a moment\.\.\./i, // Cloudflare turnstile interstitial
  /our systems have detected unusual traffic/i,
];

export function detectTorBlock(
  status: number,
  headers: Record<string, string>,
  body: string
): boolean {
  if (headers['cf-mitigated']?.toLowerCase() === 'challenge') return true;
  if (status === 403 && headers['cf-ray']) return true;
  return BLOCK_BODY_PATTERNS.some((re) => re.test(body));
}
