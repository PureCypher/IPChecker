import { describe, it, expect } from 'vitest';
import { ProviderHttpError, isRetryableStatus } from './provider-error.js';

describe('isRetryableStatus', () => {
  it('does not retry permanent client errors', () => {
    for (const s of [400, 401, 403, 404, 405, 410, 422]) {
      expect(isRetryableStatus(s)).toBe(false);
    }
  });
  it('retries throttling and transient server errors', () => {
    for (const s of [408, 425, 429, 500, 502, 503, 504]) {
      expect(isRetryableStatus(s)).toBe(true);
    }
  });
});

describe('ProviderHttpError', () => {
  it('carries status and parsed retry-after seconds as ms', () => {
    const err = new ProviderHttpError('rate limited', 429, '2');
    expect(err.status).toBe(429);
    expect(err.retryAfterMs).toBe(2000);
    expect(err.retryable).toBe(true);
    expect(err).toBeInstanceOf(Error);
  });
  it('leaves retryAfterMs undefined when no header given and is non-retryable for 401', () => {
    const err = new ProviderHttpError('bad', 401);
    expect(err.retryAfterMs).toBeUndefined();
    expect(err.retryable).toBe(false);
  });
});
