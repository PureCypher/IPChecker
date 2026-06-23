import { useState, useCallback, useRef } from 'react';
import type { GeofenceFetchResult, GeofenceVerdict } from '@ipintel/shared';

export interface GeofenceStreamState {
  isStreaming: boolean;
  error: string | null;
  startedRegions: string[];
  results: GeofenceFetchResult[];
  verdict: GeofenceVerdict | null;
}

interface UseGeofenceStreamReturn extends GeofenceStreamState {
  start: (url: string, regions?: string[]) => Promise<void>;
  cancel: () => void;
}

const initialState: GeofenceStreamState = {
  isStreaming: false,
  error: null,
  startedRegions: [],
  results: [],
  verdict: null,
};

export function useGeofenceStream(): UseGeofenceStreamReturn {
  const [state, setState] = useState<GeofenceStreamState>(initialState);
  const controllerRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState((s) => ({ ...s, isStreaming: false }));
  }, []);

  const start = useCallback(async (url: string, regions?: string[]) => {
    cancel();
    setState({ ...initialState, isStreaming: true });

    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      const response = await fetch('/api/v1/geofence/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ url, regions }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({ error: 'Request failed' }));
        setState((s) => ({ ...s, isStreaming: false, error: body.message ?? body.error ?? 'Request failed' }));
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        setState((s) => ({ ...s, isStreaming: false, error: 'No stream available' }));
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';
        for (const chunk of chunks) {
          if (!chunk.startsWith('data: ')) continue;
          const payload = chunk.slice(6);
          let evt: { event: string } & Record<string, unknown>;
          try {
            evt = JSON.parse(payload);
          } catch {
            continue;
          }

          if (evt.event === 'started') {
            setState((s) => ({ ...s, startedRegions: (evt.regions as string[]) ?? [] }));
          } else if (evt.event === 'result') {
            const result = evt as unknown as GeofenceFetchResult;
            setState((s) => ({ ...s, results: [...s.results, result] }));
          } else if (evt.event === 'verdict') {
            setState((s) => ({ ...s, verdict: evt as unknown as GeofenceVerdict }));
          } else if (evt.event === 'done') {
            setState((s) => ({ ...s, isStreaming: false }));
          } else if (evt.event === 'error') {
            setState((s) => ({
              ...s,
              isStreaming: false,
              error: (evt.error as string) ?? 'stream error',
            }));
          }
        }
      }
      setState((s) => ({ ...s, isStreaming: false }));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setState((s) => ({ ...s, isStreaming: false, error: err instanceof Error ? err.message : 'unknown error' }));
    } finally {
      controllerRef.current = null;
    }
  }, [cancel]);

  return { ...state, start, cancel };
}
