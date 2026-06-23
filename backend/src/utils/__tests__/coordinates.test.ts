import { describe, it, expect } from 'vitest';
import { normalizeCoordinate } from '../coordinates.js';

describe('normalizeCoordinate', () => {
  it('passes through finite numbers', () => {
    expect(normalizeCoordinate(37.7749)).toBe(37.7749);
    expect(normalizeCoordinate(-122.4194)).toBe(-122.4194);
  });

  it('treats 0 as a valid coordinate (not null)', () => {
    expect(normalizeCoordinate(0)).toBe(0);
  });

  it('coerces numeric strings to numbers (e.g. VPNAPI/IPQS return strings)', () => {
    expect(normalizeCoordinate('37.751')).toBe(37.751);
    expect(normalizeCoordinate('  -122.4  ')).toBe(-122.4);
  });

  it('returns null for non-finite numbers (NaN/Infinity break JSON serialization)', () => {
    expect(normalizeCoordinate(NaN)).toBeNull();
    expect(normalizeCoordinate(Infinity)).toBeNull();
    expect(normalizeCoordinate(-Infinity)).toBeNull();
  });

  it('returns null for empty / non-numeric strings', () => {
    expect(normalizeCoordinate('')).toBeNull();
    expect(normalizeCoordinate('   ')).toBeNull();
    expect(normalizeCoordinate('abc')).toBeNull();
  });

  it('returns null for null/undefined and other types', () => {
    expect(normalizeCoordinate(null)).toBeNull();
    expect(normalizeCoordinate(undefined)).toBeNull();
    expect(normalizeCoordinate(true)).toBeNull();
    expect(normalizeCoordinate({})).toBeNull();
  });
});
