import { useState, useCallback, useRef } from 'react';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';
import { apiClient } from '../lib/api';

export type ReverseDnsState = 'idle' | 'resolving' | 'complete' | 'error';

const SSE_THRESHOLD = 100;

export interface ReverseDnsProgress {
  completed: number;
  total: number;
}

export interface UseReverseDnsLookupReturn {
  state: ReverseDnsState;
  results: ReverseDnsResult[];
  summary: ReverseDnsSummary | null;
  progress: ReverseDnsProgress;
  errorMessage: string | null;
  resolve: (ips: string[]) => void;
  cancel: () => void;
  reset: () => void;
}

const INITIAL_PROGRESS: ReverseDnsProgress = { completed: 0, total: 0 };

/**
 * Hook for reverse DNS batch lookups.
 *
 * Automatically selects the appropriate mode:
 * - Standard POST (≤100 IPs): calls apiClient.reverseDnsBatch()
 * - SSE streaming (>100 IPs): POST to /api/v1/reverse-dns/stream with ReadableStream
 */
export function useReverseDnsLookup(): UseReverseDnsLookupReturn {
  const [state, setState] = useState<ReverseDnsState>('idle');
  const [results, setResults] = useState<ReverseDnsResult[]>([]);
  const [summary, setSummary] = useState<ReverseDnsSummary | null>(null);
  const [progress, setProgress] = useState<ReverseDnsProgress>(INITIAL_PROGRESS);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const cancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setState((prev) => (prev === 'resolving' ? 'idle' : prev));
  }, []);

  const reset = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setState('idle');
    setResults([]);
    setSummary(null);
    setProgress(INITIAL_PROGRESS);
    setErrorMessage(null);
  }, []);

  const resolveStandard = useCallback(async (ips: string[]) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const myId = ++requestIdRef.current;
    try {
      const data = await apiClient.reverseDnsBatch(ips, controller.signal);
      if (requestIdRef.current !== myId) return;
      setResults(data.results);
      setSummary(data.summary);
      setProgress({ completed: data.results.length, total: data.results.length });
      setState('complete');
    } catch (err) {
      // DOMException is not a subclass of Error in all environments; check name directly.
      const isAbort = err != null && (err as { name?: string }).name === 'AbortError';
      if (requestIdRef.current !== myId || isAbort) return;
      const message = err instanceof Error ? err.message : 'Reverse DNS lookup failed';
      setErrorMessage(message);
      setState('error');
    }
  }, []);

  const resolveStreaming = useCallback(async (ips: string[]) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch('/api/v1/reverse-dns/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ips }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Streaming request failed' }));
        setErrorMessage(errorData.error ?? 'Streaming request failed');
        setState('error');
        return;
      }

      if (!response.body) {
        setErrorMessage('Streaming not supported by server');
        setState('error');
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        // Keep the last potentially incomplete line in the buffer
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;

          const raw = trimmed.slice('data:'.length).trim();
          if (!raw) continue;

          let event: Record<string, unknown>;
          try {
            event = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            continue;
          }

          // The backend sends: data: {"event": "dns_start", ...fields}\n\n
          // For dns_result, the result fields are spread directly into the event object.
          // For dns_complete, the summary fields are spread directly into the event object.
          const eventType = event.event as string;

          switch (eventType) {
            case 'dns_start':
              setProgress({ completed: 0, total: Number(event.total ?? 0) });
              break;

            case 'dns_result': {
              // Result fields are spread into the event object — extract them
              const { event: _evt, ...resultFields } = event;
              setResults((prev) => [...prev, resultFields as unknown as ReverseDnsResult]);
              setProgress((prev) => ({ ...prev, completed: prev.completed + 1 }));
              break;
            }

            case 'dns_complete': {
              // Summary fields are spread into the event object
              const { event: _evt2, ...summaryFields } = event;
              setSummary(summaryFields as unknown as ReverseDnsSummary);
              setState('complete');
              break;
            }

            case 'dns_error':
              setErrorMessage(typeof event.error === 'string' ? event.error : 'Streaming error');
              setState('error');
              break;

            default:
              break;
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const message = err instanceof Error ? err.message : 'Streaming lookup failed';
      setErrorMessage(message);
      setState('error');
    } finally {
      abortControllerRef.current = null;
    }
  }, []);

  const resolve = useCallback(
    (ips: string[]) => {
      // Cancel any in-flight request before starting a new one
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }

      // Reset state for new lookup
      setState('resolving');
      setResults([]);
      setSummary(null);
      setProgress(INITIAL_PROGRESS);
      setErrorMessage(null);

      if (ips.length <= SSE_THRESHOLD) {
        resolveStandard(ips);
      } else {
        resolveStreaming(ips);
      }
    },
    [resolveStandard, resolveStreaming]
  );

  return {
    state,
    results,
    summary,
    progress,
    errorMessage,
    resolve,
    cancel,
    reset,
  };
}
