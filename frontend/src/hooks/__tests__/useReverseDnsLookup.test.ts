import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useReverseDnsLookup } from '../useReverseDnsLookup';
import { apiClient } from '../../lib/api';

vi.mock('../../lib/api', () => ({
  apiClient: {
    reverseDnsBatch: vi.fn(),
  },
}));

const mockReverseDnsBatch = vi.mocked(apiClient.reverseDnsBatch);

describe('useReverseDnsLookup', () => {
  beforeEach(() => {
    mockReverseDnsBatch.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cancel() aborts the standard path and does not set error state', async () => {
    let capturedSignal: AbortSignal | undefined;

    // Mock captures the signal and returns a promise that rejects with AbortError
    // when the signal fires (mirroring real fetch behaviour).
    mockReverseDnsBatch.mockImplementation(
      (_ips: string[], signal?: AbortSignal): Promise<never> => {
        capturedSignal = signal;
        return new Promise((_resolve, reject) => {
          if (signal) {
            signal.addEventListener('abort', () => {
              const err = new DOMException('The user aborted a request.', 'AbortError');
              reject(err);
            });
          }
        });
      }
    );

    const { result } = renderHook(() => useReverseDnsLookup());

    // Start a standard-path lookup (≤100 IPs).
    act(() => {
      result.current.resolve(['1.1.1.1', '8.8.8.8']);
    });

    expect(result.current.state).toBe('resolving');

    // Cancel should abort the in-flight request.
    act(() => {
      result.current.cancel();
    });
    // Flush microtasks so the AbortError rejection from the mock settles.
    await act(async () => {
      await Promise.resolve();
    });

    // The signal that was passed into reverseDnsBatch must be aborted.
    // This assertion genuinely fails before the fix because resolveStandard
    // never registers an AbortController, so capturedSignal is undefined.
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(true);

    // An AbortError must NOT surface as an error state.
    expect(result.current.state).toBe('idle');
    expect(result.current.errorMessage).toBeNull();
  });

  it('stale resolution does not overwrite state from a newer call', async () => {
    let resolveFirst!: (value: { results: []; summary: null }) => void;

    // First call hangs until we resolve it manually.
    mockReverseDnsBatch.mockImplementationOnce(
      (): Promise<{ results: []; summary: null }> =>
        new Promise((res) => {
          resolveFirst = res;
        })
    );

    // Second call resolves immediately.
    mockReverseDnsBatch.mockImplementationOnce(
      (): Promise<{ results: [{ ip: string; hostname: string | null; error: null }]; summary: null }> =>
        Promise.resolve({ results: [{ ip: '8.8.8.8', hostname: 'dns.google', error: null }], summary: null })
    );

    const { result } = renderHook(() => useReverseDnsLookup());

    // Start first lookup.
    act(() => {
      result.current.resolve(['1.1.1.1']);
    });

    // Start second lookup immediately — bumps requestIdRef so first is stale.
    act(() => {
      result.current.resolve(['8.8.8.8']);
    });

    // Let the second lookup settle.
    await act(async () => {
      await Promise.resolve();
    });

    // Now resolve the stale first lookup.
    await act(async () => {
      resolveFirst({ results: [], summary: null });
      await Promise.resolve();
    });

    // The stale result must NOT clobber the state; second lookup's result wins.
    expect(result.current.results).toHaveLength(1);
    expect(result.current.results[0].ip).toBe('8.8.8.8');
  });
});
