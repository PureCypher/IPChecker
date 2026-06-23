import { describe, it, expect } from 'vitest';
import type { ErrorEvent } from '@sentry/node';
import { scrubEvent } from './sentry.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a minimal Sentry-shaped event carrying request data. */
function makeEvent(overrides: {
  headers?: Record<string, string>;
  query_string?: string;
  query?: Record<string, string>;
  url?: string;
  method?: string;
} = {}): ErrorEvent {
  return {
    type: undefined,
    event_id: 'abc123',
    level: 'error',
    message: 'Something went wrong',
    request: {
      url: overrides.url ?? 'https://example.com/api/v1/lookup',
      method: overrides.method ?? 'GET',
      headers: overrides.headers ?? {},
      ...(overrides.query_string !== undefined && { query_string: overrides.query_string }),
      // 'query' is not part of RequestEventData but we include it via spread for scrubbing tests
      ...(overrides.query !== undefined && { query: overrides.query } as Record<string, unknown>),
    } as ErrorEvent['request'],
  } as unknown as ErrorEvent;
}

// ---------------------------------------------------------------------------
// scrubEvent — sensitive header removal
// ---------------------------------------------------------------------------

describe('scrubEvent – header scrubbing', () => {
  it('removes the Authorization header', () => {
    const event = makeEvent({ headers: { Authorization: 'Bearer secret-token', 'content-type': 'application/json' } });
    const result = scrubEvent(event);
    const headers = (result.request as Record<string, unknown>)['headers'] as Record<string, string>;
    expect(headers).not.toHaveProperty('Authorization');
    expect(headers['content-type']).toBe('application/json');
  });

  it('removes authorization in any case (lowercase)', () => {
    const event = makeEvent({ headers: { authorization: 'Basic dXNlcjpwYXNz' } });
    const result = scrubEvent(event);
    const headers = (result.request as Record<string, unknown>)['headers'] as Record<string, string>;
    expect(headers).not.toHaveProperty('authorization');
  });

  it('removes cookie header', () => {
    const event = makeEvent({ headers: { Cookie: 'session=abc; tracker=xyz', accept: '*/*' } });
    const result = scrubEvent(event);
    const headers = (result.request as Record<string, unknown>)['headers'] as Record<string, string>;
    expect(headers).not.toHaveProperty('Cookie');
    expect(headers['accept']).toBe('*/*');
  });

  it('removes x-api-key header (mixed case)', () => {
    const event = makeEvent({ headers: { 'X-API-Key': 'my-api-key-value', host: 'api.example.com' } });
    const result = scrubEvent(event);
    const headers = (result.request as Record<string, unknown>)['headers'] as Record<string, string>;
    expect(headers).not.toHaveProperty('X-API-Key');
    expect(headers['host']).toBe('api.example.com');
  });

  it('removes x-admin-key header', () => {
    const event = makeEvent({ headers: { 'x-admin-key': 'admin-secret', 'user-agent': 'TestAgent/1.0' } });
    const result = scrubEvent(event);
    const headers = (result.request as Record<string, unknown>)['headers'] as Record<string, string>;
    expect(headers).not.toHaveProperty('x-admin-key');
    expect(headers['user-agent']).toBe('TestAgent/1.0');
  });

  it('removes all four sensitive headers simultaneously', () => {
    const event = makeEvent({
      headers: {
        authorization: 'Bearer tok',
        cookie: 'sess=1',
        'x-api-key': 'k1',
        'x-admin-key': 'k2',
        'content-type': 'application/json',
        accept: 'application/json',
      },
    });
    const result = scrubEvent(event);
    const headers = (result.request as Record<string, unknown>)['headers'] as Record<string, string>;
    expect(headers).not.toHaveProperty('authorization');
    expect(headers).not.toHaveProperty('cookie');
    expect(headers).not.toHaveProperty('x-api-key');
    expect(headers).not.toHaveProperty('x-admin-key');
    expect(headers['content-type']).toBe('application/json');
    expect(headers['accept']).toBe('application/json');
  });

  it('preserves non-sensitive headers untouched', () => {
    const event = makeEvent({
      headers: { 'x-request-id': 'req-42', 'content-length': '128' },
    });
    const result = scrubEvent(event);
    const headers = (result.request as Record<string, unknown>)['headers'] as Record<string, string>;
    expect(headers['x-request-id']).toBe('req-42');
    expect(headers['content-length']).toBe('128');
  });
});

// ---------------------------------------------------------------------------
// scrubEvent — query string / query param removal
// ---------------------------------------------------------------------------

describe('scrubEvent – query string scrubbing', () => {
  it('removes query_string from event.request', () => {
    const event = makeEvent({ query_string: 'ip=1.2.3.4&token=secret' });
    const result = scrubEvent(event);
    expect((result.request as Record<string, unknown>)).not.toHaveProperty('query_string');
  });

  it('removes query object from event.request', () => {
    const event = makeEvent({ query: { ip: '1.2.3.4', apiKey: 'secret' } });
    const result = scrubEvent(event);
    expect((result.request as Record<string, unknown>)).not.toHaveProperty('query');
  });

  it('removes both query_string and query when both present', () => {
    const event = makeEvent({
      query_string: 'ip=1.2.3.4',
      query: { ip: '1.2.3.4' },
    });
    const result = scrubEvent(event);
    const req = result.request as Record<string, unknown>;
    expect(req).not.toHaveProperty('query_string');
    expect(req).not.toHaveProperty('query');
  });

  it('strips query component from request.url', () => {
    const event = makeEvent({ url: 'https://x/y?key=secret&token=abc' });
    const result = scrubEvent(event);
    const req = result.request as Record<string, unknown>;
    expect(req['url']).toBe('https://x/y');
  });
});

// ---------------------------------------------------------------------------
// scrubEvent — preserves other event fields
// ---------------------------------------------------------------------------

describe('scrubEvent – preservation of non-sensitive fields', () => {
  it('preserves top-level event fields (event_id, level, message)', () => {
    const event = makeEvent({ headers: { authorization: 'Bearer tok' }, query_string: 'q=1' });
    const result = scrubEvent(event);
    expect(result['event_id']).toBe('abc123');
    expect(result['level']).toBe('error');
    expect(result['message']).toBe('Something went wrong');
  });

  it('preserves request url and method', () => {
    const event = makeEvent({
      url: 'https://example.com/api/v1/lookup',
      method: 'POST',
      query_string: 'ip=1.2.3.4',
    });
    const result = scrubEvent(event);
    const req = result.request as Record<string, unknown>;
    expect(req['url']).toBe('https://example.com/api/v1/lookup');
    expect(req['method']).toBe('POST');
  });

  it('returns event unchanged when request is absent', () => {
    const event = { event_id: 'no-req', level: 'info', message: 'no request field' };
    const result = scrubEvent(event);
    expect(result).toEqual(event);
  });

  it('does not mutate the original event object', () => {
    const originalHeaders = { authorization: 'Bearer tok', accept: '*/*' };
    const event = makeEvent({ headers: originalHeaders, query_string: 'q=1' });
    const originalRequest = event['request'] as Record<string, unknown>;
    scrubEvent(event);
    // Original event must be untouched
    expect((originalRequest['headers'] as Record<string, string>)['authorization']).toBe('Bearer tok');
    expect(originalRequest['query_string']).toBe('q=1');
  });
});
