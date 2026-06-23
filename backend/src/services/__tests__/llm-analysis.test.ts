import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LLMAnalysisService } from '../llm-analysis.js';
import type { CorrelatedIpRecord } from '@ipintel/shared';

const RECORD = {
  ip: '8.8.8.8',
  metadata: { providers: [], source: 'live' },
} as unknown as CorrelatedIpRecord;

describe('LLMAnalysisService circuit breaker', () => {
  beforeEach(() => {
    process.env.LLM_ENABLED = 'true';
    process.env.LLM_PROVIDER = 'openai';
    process.env.LLM_API_KEY = 'test-key';
    process.env.LLM_CB_FAILURE_THRESHOLD = '2';
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.LLM_ENABLED;
    delete process.env.LLM_PROVIDER;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_CB_FAILURE_THRESHOLD;
  });

  it('opens the breaker after repeated failures and then fast-fails without calling fetch', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('err', { status: 500 }));
    const svc = new LLMAnalysisService();

    // Threshold is 2 → two failing calls open the breaker.
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    const callsAfterOpen = fetchSpy.mock.calls.length;

    // Next call should be short-circuited by the OPEN breaker (no new fetch).
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    expect(fetchSpy.mock.calls.length).toBe(callsAfterOpen);
  });

  it('returns null immediately when disabled', async () => {
    process.env.LLM_ENABLED = 'false';
    const svc = new LLMAnalysisService();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await svc.analyzeIP(RECORD)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
