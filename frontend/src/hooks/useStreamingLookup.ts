import { useState, useCallback, useRef } from 'react';
import type { CorrelatedIpRecord } from '@ipintel/shared';

/** Lifecycle of the asynchronous LLM threat analysis (contract C1). */
export type LlmStatus = 'idle' | 'analyzing' | 'done' | 'unavailable';

export interface StreamingLookupState {
  /** Number of providers that have completed */
  progress: number;
  /** Total number of providers being queried */
  total: number;
  /** The final correlated result (null until lookup_complete) */
  result: CorrelatedIpRecord | null;
  /** Whether the SSE stream is currently open */
  isStreaming: boolean;
  /** Error message if the lookup failed */
  error: string | null;
  /** Whether the result came from cache (instant) */
  fromCache: boolean;
  /** Names of completed providers */
  completedProviders: Array<{ name: string; success: boolean }>;
  /**
   * State of the async AI threat analysis (contract C1):
   * - `idle`        no analysis requested / not started
   * - `analyzing`   `llm_start` received, awaiting the `llm_analysis` frame
   * - `done`        analysis hydrated into `result.metadata.llmAnalysis`
   * - `unavailable` analysis was requested but failed / returned null
   */
  llmStatus: LlmStatus;
}

interface UseStreamingLookupReturn extends StreamingLookupState {
  /** Start a streaming lookup for the given IP */
  startLookup: (ip: string, options?: { forceRefresh?: boolean; includeLLMAnalysis?: boolean }) => void;
  /** Cancel an in-progress streaming lookup */
  cancel: () => void;
}

/**
 * Hook for real-time streaming IP lookups via Server-Sent Events.
 *
 * Connects to GET /api/v1/lookup/stream?ip=X.X.X.X and tracks
 * provider completion progress in real time.
 *
 * Falls back to the standard non-streaming lookup if SSE fails.
 */
export function useStreamingLookup(): UseStreamingLookupReturn {
  const [state, setState] = useState<StreamingLookupState>({
    progress: 0,
    total: 0,
    result: null,
    isStreaming: false,
    error: null,
    fromCache: false,
    completedProviders: [],
    llmStatus: 'idle',
  });

  const eventSourceRef = useRef<EventSource | null>(null);
  const fallbackAbortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const WATCHDOG_MS = 60_000;

  const cancel = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (fallbackAbortRef.current) {
      fallbackAbortRef.current.abort();
      fallbackAbortRef.current = null;
    }
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    setState((prev) => ({ ...prev, isStreaming: false }));
  }, []);

  const fallbackLookup = useCallback(async (ip: string, options?: { forceRefresh?: boolean; includeLLMAnalysis?: boolean }) => {
    const controller = new AbortController();
    fallbackAbortRef.current = controller;

    try {
      const response = await fetch('/api/v1/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip,
          forceRefresh: options?.forceRefresh ?? false,
          includeLLMAnalysis: options?.includeLLMAnalysis ?? true,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Lookup failed' }));
        setState((prev) => ({
          ...prev,
          isStreaming: false,
          error: errorData.suggestion || errorData.error || 'Lookup failed',
        }));
        return;
      }

      const data: CorrelatedIpRecord = await response.json();
      // The non-streaming POST returns the full record in one shot, including
      // llmAnalysis when it was requested and succeeded.
      const wantsLlm = options?.includeLLMAnalysis ?? true;
      const hasLlm = !!data.metadata?.llmAnalysis;
      setState((prev) => ({
        ...prev,
        isStreaming: false,
        result: data,
        progress: prev.total || (data.metadata?.providersQueried ?? 0),
        total: prev.total || (data.metadata?.providersQueried ?? 0),
        llmStatus: hasLlm ? 'done' : wantsLlm ? 'unavailable' : 'idle',
      }));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setState((prev) => ({
        ...prev,
        isStreaming: false,
        error: err instanceof Error ? err.message : 'Lookup failed',
      }));
    } finally {
      fallbackAbortRef.current = null;
    }
  }, []);

  const startLookup = useCallback(
    (ip: string, options?: { forceRefresh?: boolean; includeLLMAnalysis?: boolean }) => {
      // Cancel any existing lookup
      cancel();

      const myId = ++requestIdRef.current;
      const armWatchdog = () => {
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        watchdogRef.current = setTimeout(() => {
          if (requestIdRef.current !== myId) return;
          eventSourceRef.current?.close();
          eventSourceRef.current = null;
          setState((prev) =>
            // A hung LLM phase (result already in hand) resolves to 'unavailable'
            // rather than surfacing a hard lookup error.
            prev.result
              ? { ...prev, isStreaming: false, llmStatus: 'unavailable' }
              : { ...prev, isStreaming: false, error: 'Lookup timed out' }
          );
        }, WATCHDOG_MS);
      };
      armWatchdog();

      // Whether to expect an async LLM analysis frame (default true, matching the
      // POST fallback and backend contract). Captured in the onmessage closure so
      // `lookup_complete` knows whether to keep the stream open for `llm_analysis`.
      const wantsLlm = options?.includeLLMAnalysis ?? true;

      // Reset state
      setState({
        progress: 0,
        total: 0,
        result: null,
        isStreaming: true,
        error: null,
        fromCache: false,
        completedProviders: [],
        llmStatus: 'idle',
      });

      // Build SSE URL
      const params = new URLSearchParams({ ip });
      if (options?.forceRefresh) params.set('forceRefresh', 'true');
      if (options?.includeLLMAnalysis === false) params.set('includeLLMAnalysis', 'false');

      const url = `/api/v1/lookup/stream?${params.toString()}`;

      try {
        const eventSource = new EventSource(url);
        eventSourceRef.current = eventSource;

        eventSource.onmessage = (event) => {
          if (requestIdRef.current !== myId) return;
          armWatchdog();

          try {
            const data = JSON.parse(event.data);

            switch (data.event) {
              case 'lookup_start':
                setState((prev) => ({
                  ...prev,
                  total: data.total,
                }));
                break;

              case 'provider_complete':
                setState((prev) => ({
                  ...prev,
                  progress: data.index,
                  total: data.total,
                  completedProviders: [
                    ...prev.completedProviders,
                    { name: data.provider, success: data.success },
                  ],
                }));
                break;

              case 'correlation_complete':
                // Intermediate result (before LLM)
                setState((prev) => ({
                  ...prev,
                  result: data.data,
                }));
                break;

              case 'llm_start':
                // LLM analysis has begun; the `llm_analysis` frame will follow.
                setState((prev) => ({ ...prev, llmStatus: 'analyzing' }));
                break;

              case 'lookup_complete': {
                // The backend always emits lookup_complete BEFORE any llm_analysis
                // frame. If the record already carries llmAnalysis (e.g. a warm
                // cache hit), no llm_start/llm_analysis follows — treat it as done.
                const completed: CorrelatedIpRecord = data.data;
                const alreadyHasLlm = !!completed?.metadata?.llmAnalysis;
                // Keep the stream open only when we still expect an llm_analysis frame.
                const expectLlm = wantsLlm && !alreadyHasLlm;

                setState((prev) => ({
                  ...prev,
                  isStreaming: false,
                  result: completed,
                  fromCache: !!data.cached,
                  progress: prev.total || prev.progress,
                  llmStatus: alreadyHasLlm ? 'done' : expectLlm ? 'analyzing' : 'idle',
                }));

                if (expectLlm) {
                  // Re-arm the watchdog so a hung LLM phase eventually resolves to
                  // 'unavailable' instead of leaving the panel shimmering forever.
                  armWatchdog();
                } else {
                  // Terminal: no LLM frame will arrive, tear the stream down now.
                  if (watchdogRef.current) {
                    clearTimeout(watchdogRef.current);
                    watchdogRef.current = null;
                  }
                  eventSource.close();
                  eventSourceRef.current = null;
                }
                break;
              }

              case 'llm_analysis': {
                // True terminal frame when an LLM analysis was expected.
                if (watchdogRef.current) {
                  clearTimeout(watchdogRef.current);
                  watchdogRef.current = null;
                }
                const llm = data.data ?? null;
                setState((prev) =>
                  prev.result
                    ? {
                        ...prev,
                        llmStatus: llm ? 'done' : 'unavailable',
                        result: {
                          ...prev.result,
                          metadata: {
                            ...prev.result.metadata,
                            llmAnalysis: llm ?? prev.result.metadata?.llmAnalysis,
                          },
                        },
                      }
                    : prev
                );
                eventSource.close();
                eventSourceRef.current = null;
                break;
              }

              case 'lookup_error':
                if (watchdogRef.current) {
                  clearTimeout(watchdogRef.current);
                  watchdogRef.current = null;
                }
                setState((prev) => ({
                  ...prev,
                  isStreaming: false,
                  error: data.error,
                }));
                eventSource.close();
                eventSourceRef.current = null;
                break;
            }
          } catch (err) {
            console.warn('SSE parse error', event.data, err);
          }
        };

        eventSource.onerror = () => {
          if (requestIdRef.current !== myId) return;
          if (watchdogRef.current) {
            clearTimeout(watchdogRef.current);
            watchdogRef.current = null;
          }
          eventSource.close();
          eventSourceRef.current = null;

          // If we haven't received any result yet, fall back to non-streaming
          setState((prev) => {
            if (!prev.result && !prev.error) {
              // Fall back to non-streaming lookup
              fallbackLookup(ip, options);
              return prev; // Keep isStreaming true, fallback will set it false
            }
            // We already have a result — an error here means the LLM phase died.
            // Resolve a still-pending analysis to 'unavailable' so the panel stops shimmering.
            return {
              ...prev,
              isStreaming: false,
              llmStatus: prev.llmStatus === 'analyzing' ? 'unavailable' : prev.llmStatus,
            };
          });
        };
      } catch {
        // EventSource constructor failed (e.g., SSE not supported)
        fallbackLookup(ip, options);
      }
    },
    [cancel, fallbackLookup]
  );

  return {
    ...state,
    startLookup,
    cancel,
  };
}
