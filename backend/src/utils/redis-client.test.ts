import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock ioredis before any module under test is imported.
// Must use a class (function constructor) so `new Redis(...)` doesn't throw.
vi.mock('ioredis', () => {
  const Redis = vi.fn(function RedisMock() {
    return {};
  });
  return { default: Redis };
});

describe('getRedisClient – singleton behaviour', () => {
  beforeEach(() => {
    // Reset module registry so the module-level `instance` variable is cleared
    // between tests — prevents singleton state leaking across tests.
    vi.resetModules();
  });

  it('returns the same instance on repeated calls', async () => {
    const { getRedisClient } = await import('./redis-client.js');
    const first = getRedisClient();
    const second = getRedisClient();
    expect(first).toBe(second);
  });

  it('constructs the ioredis client exactly once across multiple calls', async () => {
    // Re-import after resetModules to get a fresh Redis mock with zero call count.
    const { default: Redis } = await import('ioredis');
    const RedisMock = Redis as ReturnType<typeof vi.fn>;
    RedisMock.mockClear();

    const { getRedisClient } = await import('./redis-client.js');

    getRedisClient();
    getRedisClient();
    getRedisClient();

    expect(RedisMock).toHaveBeenCalledTimes(1);
  });
});
