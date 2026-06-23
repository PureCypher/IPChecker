/** HTTP statuses that are worth retrying. Everything else is permanent. */
const RETRYABLE_STATUSES = new Set([408, 425, 429]);

export function isRetryableStatus(status: number): boolean {
  return status >= 500 || RETRYABLE_STATUSES.has(status);
}

/**
 * Error carrying the upstream HTTP status (and parsed Retry-After) so retry()
 * can decide whether to retry and how long to wait.
 */
export class ProviderHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(message: string, status: number, retryAfterHeader?: string | null) {
    super(message);
    this.name = 'ProviderHttpError';
    this.status = status;
    const seconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    this.retryAfterMs = Number.isFinite(seconds) ? seconds * 1000 : undefined;
  }

  get retryable(): boolean {
    return isRetryableStatus(this.status);
  }
}
