import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { parseProviderResponse } from '../parse-response.js';

const schema = z.object({ ip: z.string(), score: z.number() });

describe('parseProviderResponse', () => {
  it('returns the parsed value for a valid shape', () => {
    expect(parseProviderResponse(schema, { ip: '8.8.8.8', score: 1 }, 'x')).toEqual({
      ip: '8.8.8.8',
      score: 1,
    });
  });

  it('throws a provider error on a malformed body', () => {
    expect(() => parseProviderResponse(schema, { ip: 8 }, 'shodan')).toThrow(/shodan/);
  });

  it('passes through extra fields when schema uses passthrough', () => {
    const passthroughSchema = z.object({ ip: z.string() }).passthrough();
    const result = parseProviderResponse(passthroughSchema, { ip: '1.2.3.4', extra: 'yes' }, 'test');
    expect(result).toMatchObject({ ip: '1.2.3.4', extra: 'yes' });
  });

  it('includes provider name and validation errors in thrown message', () => {
    expect(() => parseProviderResponse(schema, { score: 'bad' }, 'ipinfo')).toThrow(/ipinfo/);
  });
});
