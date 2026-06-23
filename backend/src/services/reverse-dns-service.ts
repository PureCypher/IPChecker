import dns from 'node:dns';
import Redis from 'ioredis';
import pLimit from 'p-limit';
import type { ReverseDnsResult, ReverseDnsSummary } from '@ipintel/shared';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';

const CACHE_PREFIX = 'ipintel:rdns:v1:';
const NO_RECORD_CODES = new Set(['ENOTFOUND', 'ENODATA', 'ENOTIMP']);

interface ReverseDnsServiceOptions {
  timeoutMs?: number;
}

interface BatchResult {
  results: ReverseDnsResult[];
  summary: ReverseDnsSummary;
}

export class ReverseDnsService {
  private readonly redis: Redis;
  private readonly timeoutMs: number;

  constructor(options: ReverseDnsServiceOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? config.reverseDnsTimeoutMs;
    this.redis = new Redis(config.redisUrl);
  }

  async connect(): Promise<void> {
    // Redis connects automatically; this is a lifecycle hook for symmetry
  }

  async disconnect(): Promise<void> {
    await this.redis.quit();
  }

  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('DNS_TIMEOUT'));
      }, this.timeoutMs);

      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err: unknown) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  private async forwardConfirm(
    hostname: string,
    originalIp: string
  ): Promise<{ confirmed: boolean; resolvedIps: string[] }> {
    const isIpv6 = originalIp.includes(':');

    try {
      const ips = await (isIpv6
        ? dns.promises.resolve6(hostname)
        : dns.promises.resolve4(hostname));

      return {
        confirmed: ips.includes(originalIp),
        resolvedIps: ips,
      };
    } catch {
      return { confirmed: false, resolvedIps: [] };
    }
  }

  async resolve(ip: string): Promise<ReverseDnsResult> {
    const cacheKey = `${CACHE_PREFIX}${ip}`;

    // Check Redis cache
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached !== null) {
        const parsed = JSON.parse(cached) as ReverseDnsResult;
        return { ...parsed, cached: true };
      }
    } catch (err) {
      logger.warn({ err, ip }, 'Redis cache read failed for reverse DNS');
    }

    const startMs = Date.now();

    try {
      const hostnames = await this.withTimeout(dns.promises.reverse(ip));

      const primaryHostname = hostnames[0] ?? null;

      let forwardConfirmed = false;
      let forwardResolvedIps: string[] | null = null;

      if (primaryHostname !== null) {
        const { confirmed, resolvedIps } = await this.forwardConfirm(
          primaryHostname,
          ip
        );
        forwardConfirmed = confirmed;
        forwardResolvedIps = resolvedIps.length > 0 ? resolvedIps : null;
      }

      const result: ReverseDnsResult = {
        ip,
        hostnames: hostnames.length > 0 ? hostnames : null,
        primaryHostname,
        forwardConfirmed,
        forwardResolvedIps,
        status: 'resolved',
        responseTimeMs: Date.now() - startMs,
        cached: false,
      };

      await this.cacheResult(cacheKey, result);
      return result;
    } catch (err) {
      const responseTimeMs = Date.now() - startMs;

      if (err instanceof Error && err.message === 'DNS_TIMEOUT') {
        const result: ReverseDnsResult = {
          ip,
          hostnames: null,
          primaryHostname: null,
          forwardConfirmed: false,
          forwardResolvedIps: null,
          status: 'timeout',
          responseTimeMs,
          cached: false,
        };
        await this.cacheResult(cacheKey, result);
        return result;
      }

      const code = (err as NodeJS.ErrnoException).code;
      if (code !== undefined && NO_RECORD_CODES.has(code)) {
        const result: ReverseDnsResult = {
          ip,
          hostnames: null,
          primaryHostname: null,
          forwardConfirmed: false,
          forwardResolvedIps: null,
          status: 'no_record',
          responseTimeMs,
          cached: false,
        };
        await this.cacheResult(cacheKey, result);
        return result;
      }

      logger.error({ err, ip }, 'Unexpected error during reverse DNS lookup');

      const result: ReverseDnsResult = {
        ip,
        hostnames: null,
        primaryHostname: null,
        forwardConfirmed: false,
        forwardResolvedIps: null,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
        responseTimeMs,
        cached: false,
      };
      await this.cacheResult(cacheKey, result);
      return result;
    }
  }

  private async cacheResult(cacheKey: string, result: ReverseDnsResult): Promise<void> {
    try {
      await this.redis.setex(
        cacheKey,
        config.reverseDnsCacheTtlSeconds,
        JSON.stringify(result)
      );
    } catch (err) {
      logger.warn({ err }, 'Redis cache write failed for reverse DNS');
    }
  }

  private buildSummary(results: ReverseDnsResult[], processingTimeMs: number): ReverseDnsSummary {
    const summary: ReverseDnsSummary = {
      total: results.length,
      resolved: 0,
      noRecord: 0,
      timedOut: 0,
      errored: 0,
      cached: 0,
      processingTimeMs,
    };

    for (const r of results) {
      if (r.status === 'resolved') summary.resolved++;
      else if (r.status === 'no_record') summary.noRecord++;
      else if (r.status === 'timeout') summary.timedOut++;
      else if (r.status === 'error') summary.errored++;

      if (r.cached) summary.cached++;
    }

    return summary;
  }

  async resolveBatch(ips: string[]): Promise<BatchResult> {
    const startMs = Date.now();
    const uniqueIps = [...new Set(ips)];
    const limit = pLimit(config.reverseDnsConcurrency);

    const results = await Promise.all(uniqueIps.map((ip) => limit(() => this.resolve(ip))));

    const summary = this.buildSummary(results, Date.now() - startMs);
    return { results, summary };
  }

  async resolveStream(
    ips: string[],
    onResult: (result: ReverseDnsResult) => void,
    signal?: AbortSignal
  ): Promise<ReverseDnsSummary> {
    const startMs = Date.now();
    const uniqueIps = [...new Set(ips)];
    const limit = pLimit(config.reverseDnsConcurrency);
    const results: ReverseDnsResult[] = [];

    await Promise.all(
      uniqueIps.map((ip) =>
        limit(async () => {
          if (signal?.aborted) return;
          const result = await this.resolve(ip);
          results.push(result);
          onResult(result);
        })
      )
    );

    return this.buildSummary(results, Date.now() - startMs);
  }
}
