import type {
  CorrelatedIpRecord,
  LookupRequest,
  ErrorResponse,
  ProviderHealth,
  SystemHealth,
  WhoisResponse,
  ReverseDnsResponse,
} from '@ipintel/shared';

const API_BASE = '/api';
const DEFAULT_TIMEOUT_MS = 30000; // 30 seconds
const LOOKUP_TIMEOUT_MS = 60000; // 60 seconds for lookups (may include LLM analysis)

/**
 * API client for IP Intelligence backend
 */
export class ApiClient {
  /**
   * Helper to create a fetch request with timeout
   */
  private async fetchWithTimeout(
    url: string,
    options: RequestInit = {},
    timeoutMs: number = DEFAULT_TIMEOUT_MS
  ): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    // Compose the caller's signal with the internal timeout signal so both can cancel.
    const signals = [controller.signal, options.signal].filter(
      (s): s is AbortSignal => s != null
    );
    const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];

    try {
      const response = await fetch(url, {
        ...options,
        signal,
      });
      return response;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        // A user-initiated external abort must propagate as AbortError, not a timeout.
        if (options.signal?.aborted) {
          throw error;
        }
        throw new ApiError(
          'Request timed out. Please try again.',
          'TIMEOUT',
          408
        );
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Lookup IP address
   */
  async lookupIp(request: LookupRequest): Promise<CorrelatedIpRecord> {
    const response = await this.fetchWithTimeout(
      `${API_BASE}/v1/lookup`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      },
      LOOKUP_TIMEOUT_MS
    );

    if (!response.ok) {
      const error: ErrorResponse = await response.json();
      throw new ApiError(error.error, error.code, response.status, error);
    }

    return response.json();
  }

  /**
   * Parse an ErrorResponse envelope from a non-ok response, falling back to a
   * synthetic ApiError when the body is not JSON or lacks the expected fields.
   */
  private async toApiError(response: Response): Promise<ApiError> {
    try {
      const body: unknown = await response.json();
      if (
        body !== null &&
        typeof body === 'object' &&
        'error' in body &&
        typeof (body as Record<string, unknown>).error === 'string'
      ) {
        const envelope = body as ErrorResponse;
        return new ApiError(
          envelope.error,
          typeof envelope.code === 'string' ? envelope.code : 'HTTP_ERROR',
          response.status,
          envelope
        );
      }
    } catch {
      // Body was not valid JSON — fall through to synthetic error below.
    }
    return new ApiError(
      `Request failed with status ${response.status}`,
      'HTTP_ERROR',
      response.status
    );
  }

  /**
   * Get system health
   */
  async getSystemHealth(): Promise<SystemHealth> {
    const response = await this.fetchWithTimeout(`${API_BASE}/health`);

    if (!response.ok) {
      throw await this.toApiError(response);
    }

    return response.json();
  }

  /**
   * Get provider health
   */
  async getProvidersHealth(): Promise<{ providers: ProviderHealth[] }> {
    const response = await this.fetchWithTimeout(`${API_BASE}/v1/providers`);

    if (!response.ok) {
      throw await this.toApiError(response);
    }

    return response.json();
  }

  /**
   * Get lookup activity stats (last 24h, grouped by hour)
   */
  async getActivityStats(): Promise<
    Array<{ hour: string; lookups: number; cached: number }>
  > {
    const response = await this.fetchWithTimeout(`${API_BASE}/v1/stats/activity`);

    if (!response.ok) {
      throw await this.toApiError(response);
    }

    return response.json();
  }

  /**
   * Get threat level distribution
   */
  async getThreatDistribution(): Promise<{
    high: number;
    medium: number;
    low: number;
    unknown: number;
  }> {
    const response = await this.fetchWithTimeout(`${API_BASE}/v1/stats/threats`);

    if (!response.ok) {
      throw await this.toApiError(response);
    }

    return response.json();
  }

  /**
   * WHOIS lookup for IP or domain
   */
  async fetchWhois(target: string): Promise<WhoisResponse> {
    const response = await this.fetchWithTimeout(
      `${API_BASE}/v1/whois?target=${encodeURIComponent(target)}`,
      {},
      LOOKUP_TIMEOUT_MS
    );

    if (!response.ok) {
      const error = await response.json();
      throw new ApiError(error.error, error.code, response.status, error);
    }

    return response.json();
  }

  /**
   * Reverse DNS batch lookup for a list of IPs
   */
  async reverseDnsBatch(ips: string[], signal?: AbortSignal): Promise<ReverseDnsResponse> {
    const response = await this.fetchWithTimeout(
      `${API_BASE}/v1/reverse-dns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ips }),
        signal,
      },
      LOOKUP_TIMEOUT_MS
    );

    if (!response.ok) {
      let error: Record<string, unknown>;
      try {
        error = await response.json();
      } catch {
        throw new ApiError(
          `Reverse DNS request failed (HTTP ${response.status})`,
          'REQUEST_FAILED',
          response.status
        );
      }
      throw new ApiError(
        (error.error as string) ?? 'Reverse DNS request failed',
        (error.code as string) ?? 'UNKNOWN',
        response.status,
        error as ErrorResponse
      );
    }

    return response.json();
  }

  /**
   * Get provider stats (success rates and latencies)
   */
  async getProviderStats(): Promise<
    Array<{
      provider: string;
      successRate: number;
      avgLatencyMs: number;
      totalRequests: number;
      successCount: number;
      failureCount: number;
    }>
  > {
    const response = await this.fetchWithTimeout(`${API_BASE}/v1/stats/providers`);

    if (!response.ok) {
      throw await this.toApiError(response);
    }

    return response.json();
  }
}

/**
 * Custom API error class
 */
export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
    public details?: ErrorResponse
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Singleton API client instance
 */
export const apiClient = new ApiClient();
