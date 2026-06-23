import { describe, it, expect } from 'vitest';
import { ProviderResultSchema } from './types.js';

describe('ProviderResultSchema timedOut', () => {
  it('accepts a timedOut provider result', () => {
    const parsed = ProviderResultSchema.parse({
      provider: 'slow.example',
      success: false,
      latencyMs: 5000,
      timedOut: true,
    });
    expect(parsed.timedOut).toBe(true);
  });

  it('treats timedOut as optional (absent is valid)', () => {
    const parsed = ProviderResultSchema.parse({
      provider: 'ip-api.com',
      success: true,
      latencyMs: 42,
    });
    expect(parsed.timedOut).toBeUndefined();
  });
});
