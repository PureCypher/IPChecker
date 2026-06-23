import type { ErrorEvent } from '@sentry/node';
import { config } from './env.js';

let sentryInitialized = false;
let SentryModule: typeof import('@sentry/node') | null = null;

/** Headers that must never appear in Sentry reports. Matched case-insensitively. */
const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'x-api-key', 'x-admin-key']);

/**
 * Scrub PII and secrets from a Sentry event before it is transmitted.
 *
 * - Removes sensitive request headers (case-insensitive: authorization, cookie,
 *   x-api-key, x-admin-key).
 * - Removes `query_string` and `query` from `event.request` (raw + parsed).
 * - Strips the query component from `event.request.url` (anything after '?').
 * - All other fields are preserved unchanged (immutable — no in-place mutation).
 *
 * Exported as a pure function so it can be unit-tested without a live Sentry
 * connection.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (!event.request) {
    return event;
  }

  // Use a local cast to treat request as a plain record for dynamic key filtering.
  const req = event.request as Record<string, unknown>;

  // Build a scrubbed headers object, omitting sensitive keys (case-insensitive).
  const rawHeaders = req['headers'];
  const scrubbedHeaders =
    rawHeaders && typeof rawHeaders === 'object'
      ? Object.fromEntries(
          Object.entries(rawHeaders as Record<string, string>).filter(
            ([key]) => !SENSITIVE_HEADERS.has(key.toLowerCase())
          )
        )
      : rawHeaders;

  // Strip query component from URL to prevent secrets in ?key=... leaking.
  const rawUrl = req['url'];
  const scrubbedUrl =
    typeof rawUrl === 'string' && rawUrl.includes('?') ? rawUrl.split('?')[0] : rawUrl;

  // Build a new request object without query_string / query, with scrubbed headers and url.
  // Use explicit key inclusion rather than delete-after-spread to stay immutable.
  const scrubbedRequest = Object.fromEntries(
    Object.entries({ ...req, headers: scrubbedHeaders, url: scrubbedUrl }).filter(
      ([key]) => key !== 'query_string' && key !== 'query'
    )
  );

  return { ...event, request: scrubbedRequest };
}

/**
 * Initialize Sentry error tracking.
 *
 * Only initializes if `config.sentryDsn` is a non-empty string.
 * Safe to call multiple times — subsequent calls are no-ops.
 */
export async function initSentry(): Promise<void> {
  if (sentryInitialized) return;
  if (!config.sentryDsn) return;

  try {
    SentryModule = await import('@sentry/node');

    SentryModule.init({
      dsn: config.sentryDsn,
      environment: config.sentryEnvironment,
      release: `ipintel-backend@${config.appVersion}`,
      tracesSampleRate: 0.1,
      sendDefaultPii: false,
      beforeSend: scrubEvent,
    });

    sentryInitialized = true;
  } catch (err) {
    // If @sentry/node is not installed or fails, silently degrade
    console.warn('[sentry] Failed to initialise Sentry:', err);
    SentryModule = null;
  }
}

/**
 * Capture an exception to Sentry.
 *
 * No-op when Sentry is not configured or failed to initialise.
 */
export function captureException(
  error: unknown,
  context?: Record<string, unknown>
): void {
  if (!SentryModule) return;

  if (context) {
    SentryModule.withScope((scope) => {
      for (const [key, value] of Object.entries(context)) {
        scope.setExtra(key, value);
      }
      SentryModule!.captureException(error);
    });
  } else {
    SentryModule.captureException(error);
  }
}

/**
 * Add a breadcrumb to the current Sentry scope.
 *
 * No-op when Sentry is not configured.
 */
export function addBreadcrumb(breadcrumb: {
  category?: string;
  message?: string;
  level?: 'fatal' | 'error' | 'warning' | 'info' | 'debug';
  data?: Record<string, unknown>;
}): void {
  if (!SentryModule) return;
  SentryModule.addBreadcrumb(breadcrumb);
}
