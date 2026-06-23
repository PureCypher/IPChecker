import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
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

  it('keeps the stream open after lookup_complete and hydrates llm_analysis', () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('8.8.8.8'));
    const es = MockEventSource.instances[0];

    // lookup_complete arrives first, WITHOUT llmAnalysis → expect analysis.
    act(() => es.emit({ event: 'lookup_complete', data: { ip: '8.8.8.8', metadata: {} } }));
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.llmStatus).toBe('analyzing');
    expect(es.close).not.toHaveBeenCalled();

    act(() => es.emit({ event: 'llm_start' }));
    expect(result.current.llmStatus).toBe('analyzing');

    // llm_analysis carries the payload → merged into result.metadata.llmAnalysis.
    const llm = { summary: 'malicious', modelUsed: 'test', confidence: 90 };
    act(() => es.emit({ event: 'llm_analysis', data: llm }));
    expect(result.current.llmStatus).toBe('done');
    expect(result.current.result?.metadata?.llmAnalysis).toEqual(llm);
    expect(es.close).toHaveBeenCalled();
  });

  it('marks llm analysis unavailable when llm_analysis is null', () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('8.8.8.8'));
    const es = MockEventSource.instances[0];

    act(() => es.emit({ event: 'lookup_complete', data: { ip: '8.8.8.8', metadata: {} } }));
    act(() => es.emit({ event: 'llm_analysis', data: null }));
    expect(result.current.llmStatus).toBe('unavailable');
    expect(result.current.result?.metadata?.llmAnalysis).toBeUndefined();
    expect(es.close).toHaveBeenCalled();
  });

  it('closes immediately and marks done when lookup_complete already carries llmAnalysis', () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('8.8.8.8'));
    const es = MockEventSource.instances[0];

    const llm = { summary: 'cached', modelUsed: 'test', confidence: 50 };
    act(() =>
      es.emit({
        event: 'lookup_complete',
        cached: true,
        data: { ip: '8.8.8.8', metadata: { llmAnalysis: llm } },
      })
    );
    expect(result.current.llmStatus).toBe('done');
    expect(result.current.result?.metadata?.llmAnalysis).toEqual(llm);
    expect(es.close).toHaveBeenCalled();
  });

  it('resolves to unavailable if the LLM phase times out via the watchdog', () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('8.8.8.8'));
    const es = MockEventSource.instances[0];

    act(() => es.emit({ event: 'lookup_complete', data: { ip: '8.8.8.8', metadata: {} } }));
    expect(result.current.llmStatus).toBe('analyzing');

    // No llm_analysis ever arrives; advance past the watchdog window.
    act(() => vi.runAllTimers());
    expect(result.current.llmStatus).toBe('unavailable');
    expect(result.current.error).toBeNull();
  });

  it('does not expect llm_analysis when includeLLMAnalysis is false', () => {
    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('8.8.8.8', { includeLLMAnalysis: false }));
    const es = MockEventSource.instances[0];

    act(() => es.emit({ event: 'lookup_complete', data: { ip: '8.8.8.8', metadata: {} } }));
    expect(result.current.llmStatus).toBe('idle');
    expect(es.close).toHaveBeenCalled();
  });

  it('ignores a stale onerror from a previous lookup', async () => {
    // Spy on fetch so we can assert the stale onerror never triggers fallbackLookup.
    // Without the requestIdRef guard, the stale onerror would call fallbackLookup which
    // calls fetch — this spy would record that call and the assertion below would fail.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());

    const { result } = renderHook(() => useStreamingLookup());
    act(() => result.current.startLookup('1.1.1.1'));
    const first = MockEventSource.instances[0];

    // Start a second lookup — this bumps requestIdRef.current so lookup #1 is stale.
    act(() => result.current.startLookup('8.8.8.8'));

    // Fire the stale onerror from lookup #1.
    act(() => first.onerror?.());

    // The stale onerror must NOT invoke fallbackLookup (i.e. fetch).
    // This assertion genuinely fails if the `if (requestIdRef.current !== myId) return`
    // guard is removed from onerror, because then fallbackLookup would be called.
    expect(fetchSpy).not.toHaveBeenCalled();

    // Secondary check: no error state should have been set by the stale path.
    expect(result.current.error).toBeNull();
  });
});
