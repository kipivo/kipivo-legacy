import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { createAuthRateLimitStorage, createRedisRateLimitStore } from "./rate-limit";

function createFakeRedis() {
  const buckets = new Map<string, { count: number; expiresAt: number }>();
  return {
    buckets,
    consumeRateLimit: vi.fn(
      async (key: string, { max, windowSeconds }: { max: number; windowSeconds: number }) => {
        const now = Date.now();
        const existing = buckets.get(key);
        if (!existing || existing.expiresAt <= now) {
          const expiresAt = now + windowSeconds * 1000;
          buckets.set(key, { count: 1, expiresAt });
          return {
            allowed: true,
            count: 1,
            remaining: max - 1,
            msBeforeNext: windowSeconds * 1000,
          };
        }
        if (existing.count >= max) {
          return {
            allowed: false,
            count: existing.count,
            remaining: 0,
            msBeforeNext: Math.max(1, existing.expiresAt - now),
          };
        }
        existing.count += 1;
        return {
          allowed: true,
          count: existing.count,
          remaining: Math.max(0, max - existing.count),
          msBeforeNext: Math.max(1, existing.expiresAt - now),
        };
      },
    ),
  };
}

describe("Redis rate limiting", () => {
  it("shares limits across instances, isolates installations by namespace, and returns Retry-After", async () => {
    const redis = createFakeRedis();
    const storeA = createRedisRateLimitStore(redis, {
      databaseUrl: "postgresql://db.example/instance-a",
      authSecret: "secret-a-long-enough-for-hmac-isolation",
    });
    const storeB = createRedisRateLimitStore(redis, {
      databaseUrl: "postgresql://db.example/instance-a",
      authSecret: "secret-a-long-enough-for-hmac-isolation",
    });
    const otherInstance = createRedisRateLimitStore(redis, {
      databaseUrl: "postgresql://db.example/instance-b",
      authSecret: "secret-b-long-enough-for-hmac-isolation",
    });

    expect(await storeA.consume("session:192.0.2.1", { max: 2, windowSeconds: 10 })).toEqual({
      allowed: true,
      retryAfterSeconds: null,
    });
    expect(await storeB.consume("session:192.0.2.1", { max: 2, windowSeconds: 10 })).toEqual({
      allowed: true,
      retryAfterSeconds: null,
    });
    const blocked = await storeA.consume("session:192.0.2.1", { max: 2, windowSeconds: 10 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // A separate installation sharing the same Redis server gets its own namespace.
    expect(await otherInstance.consume("session:192.0.2.1", { max: 2, windowSeconds: 10 })).toEqual(
      { allowed: true, retryAfterSeconds: null },
    );
    for (const key of redis.buckets.keys()) {
      expect(key).not.toContain("postgresql://");
      expect(key).not.toContain("secret-");
    }
  });

  it("falls back to in-memory limiting when Redis errors or times out", async () => {
    const brokenRedis = {
      consumeRateLimit: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    };
    const store = createRedisRateLimitStore(brokenRedis, {
      databaseUrl: "postgresql://db.example/kipivo",
      authSecret: "secret-long-enough-for-hmac-isolation",
    });

    expect(await store.consume("session:192.0.2.9", { max: 1, windowSeconds: 10 })).toEqual({
      allowed: true,
      retryAfterSeconds: null,
    });
    const limited = await store.consume("session:192.0.2.9", { max: 1, windowSeconds: 10 });
    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    const slowRedis = {
      consumeRateLimit: vi.fn(() => new Promise<never>(() => {})),
    };
    const timedOutStore = createRedisRateLimitStore(slowRedis, {
      databaseUrl: "postgresql://db.example/kipivo",
      authSecret: "secret-long-enough-for-hmac-isolation",
      timeoutMs: 15,
    });
    expect(
      await timedOutStore.consume("session:192.0.2.10", { max: 1, windowSeconds: 10 }),
    ).toEqual({ allowed: true, retryAfterSeconds: null });
  });

  it("adapts the store for Better Auth customStorage and enforces 429 on file routes", async () => {
    const redis = createFakeRedis();
    const store = createRedisRateLimitStore(redis, {
      databaseUrl: "postgresql://db.example/kipivo",
      authSecret: "secret-long-enough-for-hmac-isolation",
    });
    const authStorage = createAuthRateLimitStorage(store);

    expect(await authStorage.consume("192.0.2.5|/sign-in/email", { window: 10, max: 1 })).toEqual({
      allowed: true,
      retryAfter: null,
    });
    const denied = await authStorage.consume("192.0.2.5|/sign-in/email", { window: 10, max: 1 });
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfter).toBeGreaterThanOrEqual(1);

    const app = createApp({
      trustProxy: true,
      rateLimit: {
        consume: vi.fn(async () => ({ allowed: false, retryAfterSeconds: 7 })),
      },
      authentication: {
        handle: async () => new Response(),
        identify: () => ({ readSession: async () => null, getActorId: async () => "owner-1" }),
        trustedOrigins: ["https://app.example"],
        cookiePrefix: "kipivo",
      },
      procedures: {
        files: {
          list: vi.fn(),
          upload: vi.fn(),
          download: vi.fn(),
          remove: vi.fn(),
        },
      } as never,
    });

    const response = await app.request(
      "/api/v1/files/00000000-0000-4000-8000-000000000001/content",
      {
        headers: { "X-Real-IP": "192.0.2.5" },
      },
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("7");
  });
});
