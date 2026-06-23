import Redis from 'ioredis';
import { config } from '../config/env.js';

/**
 * Shared lazy ioredis singleton.
 *
 * Options mirror CacheService so all consumers share identical connection
 * behaviour:
 *   - lazyConnect: true  — no connection until the first command
 *   - maxRetriesPerRequest: 3
 *   - retryStrategy: give up after 3 attempts, otherwise back-off up to 3 s
 */

let instance: Redis | null = null;

export function getRedisClient(): Redis {
  if (instance !== null) {
    return instance;
  }

  const client = new Redis(config.redisUrl, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => {
      if (times > 3) return null;
      return Math.min(times * 100, 3000);
    },
    lazyConnect: true,
  });

  instance = client;
  return instance;
}
