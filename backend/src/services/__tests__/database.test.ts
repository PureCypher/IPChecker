import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CorrelatedIpRecord } from '@ipintel/shared';

// ---------------------------------------------------------------------------
// Mock @prisma/client before importing DatabaseService so the constructor
// picks up the spy instances rather than a real PrismaClient.
// ---------------------------------------------------------------------------

const mockUpsert = vi.fn();
const mockFindUnique = vi.fn();

vi.mock('@prisma/client', () => {
  class PrismaClient {
    $connect = vi.fn();
    $disconnect = vi.fn();
    $queryRaw = vi.fn();
    ipRecord = {
      upsert: mockUpsert,
      findUnique: mockFindUnique,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(_opts?: any) {}
  }
  return { PrismaClient };
});

// Import after mocks are in place.
import { DatabaseService } from '../database.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const NOW = new Date('2026-06-23T00:00:00.000Z');
const EXPIRES = new Date('2026-07-23T00:00:00.000Z');

/** A full CorrelatedIpRecord including every extras field */
function makeRecord(overrides: Partial<CorrelatedIpRecord> = {}): CorrelatedIpRecord {
  return {
    ip: '1.2.3.4',
    asn: 'AS1234',
    org: 'Example Corp',
    location: {
      country: 'US',
      region: 'California',
      city: 'San Francisco',
      coordinates: { lat: 37.7749, lon: -122.4194 },
      timezone: 'America/Los_Angeles',
    },
    flags: { isProxy: false, isVpn: true, isTor: false, isHosting: false, confidence: 80 },
    threat: { abuseScore: 10, riskLevel: 'low' },
    metadata: {
      providers: [{ provider: 'test', success: true, latencyMs: 100 }],
      conflicts: undefined,
      source: 'live',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      expiresAt: EXPIRES.toISOString(),
      ttlSeconds: 2592000,
      warnings: ['warn-1', 'warn-2'],
      partialData: true,
      providersQueried: 5,
      providersSucceeded: 3,
      llmAnalysis: {
        summary: 'Test summary',
        riskAssessment: 'Low risk',
        recommendations: ['Monitor'],
        threatIndicators: [],
        confidence: 75,
        analysisTimestamp: NOW.toISOString(),
        modelUsed: 'test-model',
      },
    },
    ...overrides,
  };
}

/** Simulates a raw DB row returned by findUnique */
function makeDbRow(record: CorrelatedIpRecord, dbMetadata: Record<string, unknown> | null) {
  return {
    ip: record.ip,
    asn: record.asn ?? null,
    org: record.org ?? null,
    country: record.location.country ?? null,
    region: record.location.region ?? null,
    city: record.location.city ?? null,
    latitude: record.location.coordinates ? { toString: () => String(record.location.coordinates!.lat) } : null,
    longitude: record.location.coordinates ? { toString: () => String(record.location.coordinates!.lon) } : null,
    timezone: record.location.timezone ?? null,
    flags: record.flags,
    threat: record.threat,
    providers: record.metadata.providers,
    conflicts: record.metadata.conflicts ?? null,
    metadata: dbMetadata,
    source: record.metadata.source,
    hash: 'testhash',
    createdAt: NOW,
    updatedAt: NOW,
    expiresAt: EXPIRES,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DatabaseService', () => {
  let db: DatabaseService;

  beforeEach(() => {
    vi.clearAllMocks();
    db = new DatabaseService();
  });

  // ── saveIpRecord ──────────────────────────────────────────────────────────

  describe('saveIpRecord', () => {
    it('persists extras into the metadata column on create and update', async () => {
      mockUpsert.mockResolvedValue({});

      const record = makeRecord();
      await db.saveIpRecord(record);

      expect(mockUpsert).toHaveBeenCalledOnce();
      const [call] = mockUpsert.mock.calls;
      const { create, update } = call[0] as { create: Record<string, unknown>; update: Record<string, unknown> };

      const expectedMetadata = {
        warnings: ['warn-1', 'warn-2'],
        partialData: true,
        providersQueried: 5,
        providersSucceeded: 3,
        llmAnalysis: record.metadata.llmAnalysis,
      };

      expect(create['metadata']).toEqual(expectedMetadata);
      expect(update['metadata']).toEqual(expectedMetadata);
    });

    it('persists null extras when fields are absent', async () => {
      mockUpsert.mockResolvedValue({});

      const record = makeRecord();
      // Remove optional extras
      const { warnings, partialData, providersQueried, providersSucceeded, llmAnalysis, ...rest } =
        record.metadata;
      const stripped: CorrelatedIpRecord = { ...record, metadata: { ...rest } as typeof record.metadata };

      await db.saveIpRecord(stripped);

      const [call] = mockUpsert.mock.calls;
      const { create } = call[0] as { create: Record<string, unknown> };
      const meta = create['metadata'] as Record<string, unknown>;

      expect(meta['warnings']).toBeUndefined();
      expect(meta['partialData']).toBeUndefined();
      expect(meta['providersQueried']).toBeUndefined();
      expect(meta['providersSucceeded']).toBeUndefined();
      expect(meta['llmAnalysis']).toBeUndefined();
    });
  });

  // ── getIpRecord ───────────────────────────────────────────────────────────

  describe('getIpRecord', () => {
    it('reconstructs extras from metadata column', async () => {
      const record = makeRecord();
      const dbMetadata = {
        warnings: record.metadata.warnings,
        partialData: record.metadata.partialData,
        providersQueried: record.metadata.providersQueried,
        providersSucceeded: record.metadata.providersSucceeded,
        llmAnalysis: record.metadata.llmAnalysis,
      };

      mockFindUnique.mockResolvedValue(makeDbRow(record, dbMetadata));

      const result = await db.getIpRecord('1.2.3.4');

      expect(result).not.toBeNull();
      expect(result!.metadata.warnings).toEqual(['warn-1', 'warn-2']);
      expect(result!.metadata.partialData).toBe(true);
      expect(result!.metadata.providersQueried).toBe(5);
      expect(result!.metadata.providersSucceeded).toBe(3);
      expect(result!.metadata.llmAnalysis).toEqual(record.metadata.llmAnalysis);
    });

    it('handles old rows with null metadata column gracefully (no crash)', async () => {
      const record = makeRecord();
      mockFindUnique.mockResolvedValue(makeDbRow(record, null));

      const result = await db.getIpRecord('1.2.3.4');

      expect(result).not.toBeNull();
      // Extras absent — no crash, base fields intact
      expect(result!.metadata.warnings).toBeUndefined();
      expect(result!.metadata.partialData).toBeUndefined();
      expect(result!.metadata.providersQueried).toBeUndefined();
      expect(result!.ip).toBe('1.2.3.4');
    });

    it('returns null when record not found', async () => {
      mockFindUnique.mockResolvedValue(null);
      const result = await db.getIpRecord('9.9.9.9');
      expect(result).toBeNull();
    });

    it('returns null when record is expired', async () => {
      const record = makeRecord();
      const expiredRow = makeDbRow(record, null);
      expiredRow.expiresAt = new Date('2020-01-01T00:00:00.000Z');
      mockFindUnique.mockResolvedValue(expiredRow);

      const result = await db.getIpRecord('1.2.3.4');
      expect(result).toBeNull();
    });
  });
});
