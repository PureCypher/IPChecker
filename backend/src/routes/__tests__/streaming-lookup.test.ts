import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import { streamingLookupRoutes } from '../streaming-lookup.js';
import type { CorrelatedIpRecord } from '@ipintel/shared';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('../../middleware/api-key-auth.js', () => ({
  apiKeyAuth: vi.fn((_req: unknown, _reply: unknown, done: () => void) => done()),
}));

vi.mock('../../config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

// Minimal correlated record used across tests.
const BASE_RECORD: CorrelatedIpRecord = {
  ip: '8.8.8.8',
  location: { latitude: 0, longitude: 0 },
  flags: { isVpn: false, isTor: false, isProxy: false, isDatacenter: false, confidence: 0 },
  threat: { score: 0 },
  metadata: {
    providers: [],
    source: 'live',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    expiresAt: new Date().toISOString(),
    ttlSeconds: 86400,
  },
} as unknown as CorrelatedIpRecord;

const ENRICHED_RECORD: CorrelatedIpRecord = {
  ...BASE_RECORD,
  metadata: {
    ...BASE_RECORD.metadata,
    llmAnalysis: {
      threatAssessment: 'low',
      summary: 'Google DNS',
      indicators: [],
      recommendations: [],
      confidence: 0.9,
    } as unknown as CorrelatedIpRecord['metadata']['llmAnalysis'],
  },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a Fastify instance with the streaming-lookup route registered and a
 * fully mocked ipLookupService.  Returns the app and the service mock so
 * individual tests can override behaviour.
 */
function buildApp(serviceOverrides: Partial<ReturnType<typeof makeService>> = {}) {
  const service = { ...makeService(), ...serviceOverrides };
  const app = Fastify();
  app.register(streamingLookupRoutes, { ipLookupService: service as never });
  return { app, service };
}

function makeService() {
  const providerManager = {
    getProviderCount: vi.fn(() => 1),
    queryAll: vi.fn(async (_ip: string, _timeout: number, progress: (e: unknown) => void) => {
      progress({ provider: 'test', success: true, index: 0, total: 1 });
      return [{ provider: 'test', success: true, data: {} }];
    }),
  };
  const correlationService = {
    correlate: vi.fn((_ip: string) => ({ ...BASE_RECORD })),
  };
  return {
    getCached: vi.fn(async () => null),
    isLlmEnabled: vi.fn(() => true),
    getProviderManager: vi.fn(() => providerManager),
    getCorrelationService: vi.fn(() => correlationService),
    getCacheTtlSeconds: vi.fn(() => 86400),
    getGlobalTimeoutMs: vi.fn(() => 30_000),
    saveResult: vi.fn(async () => undefined),
    lookup: vi.fn(async () => BASE_RECORD),
    enrichWithLLM: vi.fn(async () => ENRICHED_RECORD),
  };
}

// ---------------------------------------------------------------------------
// SSE stream capture helper
//
// reply.hijack() prevents Fastify from writing the response, so app.inject()
// returns an empty body.  We intercept raw.write / raw.end on the ServerResponse
// by hooking into Fastify's onSend / onResponse lifecycle — but the simplest
// approach for hijacked streams is to collect writes via a spy on the raw
// socket's write method.
//
// Strategy: drive the request with app.inject(), which still calls the handler
// (including raw.write calls), and collect those writes via a module-level spy.
// ---------------------------------------------------------------------------

/**
 * Parse the SSE event objects written to raw.write from an inject() call.
 * app.inject()'s response.payload will be empty for hijacked streams, so we
 * capture raw writes differently: we monkey-patch the ServerResponse prototype
 * temporarily and collect lines written during the request.
 */
/**
 * Capture ALL raw writes from the handler (including SSE comment lines like
 * `:heartbeat\n\n` that are not `data:` events).
 */
async function collectRawChunks(
  app: ReturnType<typeof Fastify>,
  url: string
): Promise<string[]> {
  const written: string[] = [];

  const { ServerResponse } = await import('node:http');
  const origWrite = ServerResponse.prototype.write;
  ServerResponse.prototype.write = function (chunk: unknown, ...args: unknown[]) {
    if (typeof chunk === 'string') written.push(chunk);
    else if (Buffer.isBuffer(chunk)) written.push(chunk.toString());
    // @ts-expect-error – runtime arity variance
    return origWrite.call(this, chunk, ...args);
  };

  try {
    await app.inject({ method: 'GET', url });
  } finally {
    ServerResponse.prototype.write = origWrite;
  }

  return written;
}

async function collectSseEvents(
  app: ReturnType<typeof Fastify>,
  url: string
): Promise<Array<Record<string, unknown>>> {
  const written = await collectRawChunks(app, url);

  // NOTE: process-wide prototype patch; safe under vitest's default pool (files concurrent, tests-within-file sequential) because collectRawChunks restores it in finally. Would need rework under --pool=vmThreads (shared module cache).

  // Parse SSE lines: `data: {...}\n\n`
  return written
    .flatMap((chunk) => chunk.split('\n\n'))
    .map((line) => line.trim())
    .filter((line) => line.startsWith('data: '))
    .map((line) => {
      try {
        return JSON.parse(line.slice('data: '.length)) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((e): e is Record<string, unknown> => e !== null);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('streamingLookupRoutes – live path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('emits lookup_complete BEFORE llm_analysis (verdict first, contract C1)', async () => {
    const { app, service } = buildApp();
    await app.ready();

    const events = await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    const types = events.map((e) => e['event']);
    const lcIdx = types.indexOf('lookup_complete');
    const laIdx = types.indexOf('llm_analysis');

    expect(lcIdx).toBeGreaterThanOrEqual(0);
    expect(laIdx).toBeGreaterThanOrEqual(0);
    expect(lcIdx).toBeLessThan(laIdx);
    // enrichWithLLM should have been called (not lookup)
    expect(service.enrichWithLLM).toHaveBeenCalledOnce();
  });

  it('does NOT re-invoke lookup() for the LLM step', async () => {
    const { app, service } = buildApp();
    await app.ready();

    await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    // lookup() should never have been called — enrichWithLLM is used instead
    expect(service.lookup).not.toHaveBeenCalled();
  });

  it('calls enrichWithLLM with the correlated record', async () => {
    const { app, service } = buildApp();
    await app.ready();

    await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    expect(service.enrichWithLLM).toHaveBeenCalledWith(
      expect.objectContaining({ ip: '8.8.8.8' })
    );
  });

  it('emits llm_analysis event with LLM payload', async () => {
    const { app } = buildApp();
    await app.ready();

    const events = await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    const llmEvent = events.find((e) => e['event'] === 'llm_analysis');
    expect(llmEvent).toBeDefined();
    // data should carry the llmAnalysis from the enriched record
    expect(llmEvent?.['data']).toEqual(
      expect.objectContaining({ threatAssessment: 'low', summary: 'Google DNS' })
    );
  });

  it('skips LLM events when includeLLMAnalysis=false', async () => {
    const { app, service } = buildApp();
    await app.ready();

    const events = await collectSseEvents(
      app,
      '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=false'
    );

    const types = events.map((e) => e['event']);
    expect(types).toContain('lookup_complete');
    expect(types).not.toContain('llm_analysis');
    expect(service.enrichWithLLM).not.toHaveBeenCalled();
  });

  it('skips LLM events when isLlmEnabled returns false', async () => {
    const { app, service } = buildApp({ isLlmEnabled: vi.fn(() => false) });
    await app.ready();

    const events = await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    const types = events.map((e) => e['event']);
    expect(types).toContain('lookup_complete');
    expect(types).not.toContain('llm_analysis');
    expect(service.enrichWithLLM).not.toHaveBeenCalled();
  });

  it('degrades gracefully when enrichWithLLM rejects after verdict sent', async () => {
    const { app, service } = buildApp({
      enrichWithLLM: vi.fn(async () => {
        throw new Error('LLM service unavailable');
      }),
    });
    await app.ready();

    const events = await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    const types = events.map((e) => e['event']);
    const lcIdx = types.indexOf('lookup_complete');
    const laIdx = types.indexOf('llm_analysis');
    const leIdx = types.indexOf('lookup_error');

    // lookup_complete must come before llm_analysis
    expect(lcIdx).toBeGreaterThanOrEqual(0);
    expect(laIdx).toBeGreaterThanOrEqual(0);
    expect(lcIdx).toBeLessThan(laIdx);
    // lookup_error must NOT be emitted (graceful degradation)
    expect(leIdx).toBe(-1);
    // llm_analysis must carry null (error gracefully handled)
    const llmEvent = events[laIdx];
    expect(llmEvent?.['data']).toBeNull();
  });
});

describe('streamingLookupRoutes – cache-hit path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('emits lookup_complete (cached:true) before llm_analysis on cache hit', async () => {
    const cachedRecord: CorrelatedIpRecord = {
      ...BASE_RECORD,
      metadata: { ...BASE_RECORD.metadata, source: 'cache' },
    };

    const { app, service } = buildApp({
      getCached: vi.fn(async () => cachedRecord),
    });
    await app.ready();

    const events = await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    const types = events.map((e) => e['event']);
    const lcIdx = types.indexOf('lookup_complete');
    const laIdx = types.indexOf('llm_analysis');

    expect(lcIdx).toBeGreaterThanOrEqual(0);
    expect(laIdx).toBeGreaterThanOrEqual(0);
    expect(lcIdx).toBeLessThan(laIdx);

    // The lookup_complete event should carry cached:true
    const lcEvent = events[lcIdx];
    expect(lcEvent?.['cached']).toBe(true);

    // lookup() must NOT be re-invoked
    expect(service.lookup).not.toHaveBeenCalled();
    // enrichWithLLM IS called for the separate llm_analysis event
    expect(service.enrichWithLLM).toHaveBeenCalledWith(expect.objectContaining({ ip: '8.8.8.8' }));
  });

  it('skips llm_analysis on cache hit when llmAnalysis already present', async () => {
    const cachedWithLlm: CorrelatedIpRecord = {
      ...BASE_RECORD,
      metadata: {
        ...BASE_RECORD.metadata,
        source: 'cache',
        llmAnalysis: { threatAssessment: 'low' } as unknown as CorrelatedIpRecord['metadata']['llmAnalysis'],
      },
    };

    const { app, service } = buildApp({
      getCached: vi.fn(async () => cachedWithLlm),
    });
    await app.ready();

    const events = await collectSseEvents(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=true');

    const types = events.map((e) => e['event']);
    expect(types).toContain('lookup_complete');
    expect(types).not.toContain('llm_analysis');
    expect(service.enrichWithLLM).not.toHaveBeenCalled();
  });
});

describe('streamingLookupRoutes – heartbeat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    delete process.env['SSE_HEARTBEAT_MS'];
  });

  it('writes SSE heartbeats during a slow provider phase', async () => {
    process.env['SSE_HEARTBEAT_MS'] = '10';

    // Slow queryAll: holds for ~60ms so at least a couple of 10ms heartbeats fire.
    const { app } = buildApp({
      getCached: vi.fn(async () => null),
      getProviderManager: vi.fn(() => ({
        getProviderCount: vi.fn(() => 1),
        queryAll: vi.fn(
          async (_ip: string, _timeout: number, _progress: unknown, _signal: unknown) => {
            await new Promise((resolve) => setTimeout(resolve, 60));
            return [{ provider: 'slow', success: true, data: {} }];
          }
        ),
      })),
    });
    await app.ready();

    const rawChunks = await collectRawChunks(app, '/lookup/stream?ip=8.8.8.8&includeLLMAnalysis=false');
    const allText = rawChunks.join('');

    expect(allText).toContain(':heartbeat');
  });
});
