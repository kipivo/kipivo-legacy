import type { AuthRateLimitStorage } from "@kipivo/auth/factory";
import type { Cache } from "@kipivo/cache/factory";
import { createHmac } from "node:crypto";
import { RateLimiterMemory, RateLimiterRes } from "rate-limiter-flexible";

interface RateLimitRule {
  max: number;
  windowSeconds: number;
}

interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number | null;
}

export interface RateLimitStore {
  consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision>;
}

function toRetryAfterSeconds(msBeforeNext: number) {
  return Math.max(1, Math.ceil(msBeforeNext / 1000));
}

export function createMemoryRateLimitStore(): RateLimitStore {
  const limiters = new Map<string, RateLimiterMemory>();

  function limiterFor({ max, windowSeconds }: RateLimitRule) {
    const id = `${max}:${windowSeconds}`;
    let limiter = limiters.get(id);
    if (!limiter) {
      limiter = new RateLimiterMemory({ points: max, duration: windowSeconds });
      limiters.set(id, limiter);
    }
    return limiter;
  }

  return {
    async consume(key, rule) {
      try {
        await limiterFor(rule).consume(key);
        return { allowed: true, retryAfterSeconds: null };
      } catch (cause) {
        if (!(cause instanceof RateLimiterRes)) throw cause;
        return { allowed: false, retryAfterSeconds: toRetryAfterSeconds(cause.msBeforeNext) };
      }
    },
  };
}

export function createRedisRateLimitStore(
  cache: Pick<Cache, "consumeRateLimit">,
  {
    databaseUrl,
    authSecret,
    timeoutMs = 250,
    fallback = createMemoryRateLimitStore(),
  }: {
    databaseUrl: string;
    authSecret: string;
    timeoutMs?: number;
    fallback?: RateLimitStore;
  },
): RateLimitStore {
  // Installations sharing Redis must not collide on rate-limit counters.
  const namespace = createHmac("sha256", authSecret).update(databaseUrl).digest("hex");

  return {
    async consume(key, rule) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          cache.consumeRateLimit(`rl:v1:${namespace}:${key}`, rule),
          new Promise<undefined>((resolve) => {
            timer = globalThis.setTimeout(() => resolve(undefined), timeoutMs);
          }),
        ]);
        if (result) {
          return {
            allowed: result.allowed,
            retryAfterSeconds: result.allowed ? null : toRetryAfterSeconds(result.msBeforeNext),
          };
        }
      } catch {
        // Fall through to the local limiter so a Redis outage neither crashes requests nor drops protection.
      } finally {
        clearTimeout(timer);
      }
      return fallback.consume(key, rule);
    },
  };
}

export function createAuthRateLimitStorage(store: RateLimitStore): AuthRateLimitStorage {
  return {
    async consume(key, { window, max }) {
      const result = await store.consume(`auth:${key}`, { max, windowSeconds: window });
      return { allowed: result.allowed, retryAfter: result.retryAfterSeconds };
    },
  };
}
