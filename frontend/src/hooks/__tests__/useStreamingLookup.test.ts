import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useStreamingLookup } from '../useStreamingLookup';

class MockEventSource {
  static instances: MockEventSource[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }
  emit(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

describe('useStreamingLookup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockEventSource.instances = [];
    (globalThis as unknown as { EventSource: unknown }).EventSource = MockEventSource;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('times out via the watchdog when the stream stalls', async () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('8.8.8.8'));
    // Advance past the 60s watchdog window; act flushes React state synchronously
    act(() => vi.runAllTimers());
    expect(result.current.error).toBe('Lookup timed out');
    expect(result.current.isStreaming).toBe(false);
  });

  it('ignores a stale onerror from a previous lookup', async () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('1.1.1.1'));
    const first = MockEventSource.instances[0];
    act(() => result.current.startLookup('8.8.8.8'));
    act(() => first.onerror?.());
    expect(result.current.error).toBeNull();
  });
});
