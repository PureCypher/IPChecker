/**
 * Query parameter names that must never appear in logs or error reports.
 */
const SENSITIVE_QUERY_PARAMS = ['api_key', 'apikey', 'token', 'key'];

/**
 * Remove sensitive query parameters from a URL string so it is safe to log.
 * Passthrough when there is no query string.
 */
export function stripSensitiveQuery(url: string): string {
  const qIndex = url.indexOf('?');
  if (qIndex === -1) {
    return url;
  }

  const path = url.slice(0, qIndex);
  const params = new URLSearchParams(url.slice(qIndex + 1));
  // Match case-insensitively: clients may send API_KEY, Token, etc.
  for (const name of [...params.keys()]) {
    if (SENSITIVE_QUERY_PARAMS.includes(name.toLowerCase())) {
      params.delete(name);
    }
  }

  const rest = params.toString();
  return rest ? `${path}?${rest}` : path;
}
