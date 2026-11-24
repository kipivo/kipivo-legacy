import { describe, expect, it, vi } from "vitest";
import { createAuthSecondaryStorage } from "./auth-storage";

describe("createAuthSecondaryStorage", () => {
  it("namespaces Better Auth keys and forwards get, set with normalized TTL, and delete", async () => {
    const data = new Map<string, { value: string; ttl?: number }>();
    const counters = new Map<string, number>();
    const cache = {
      get: vi.fn(async (key: string) => data.get(key)?.value ?? null),
      getAndDelete: vi.fn(async (key: string) => {
        const entry = data.get(key)?.value ?? null;
        data.delete(key);
        return entry;
      }),
      increment: vi.fn(async (key: string) => {
        const next = (counters.get(key) ?? 0) + 1;
        counters.set(key, next);
        return next;
      }),
      set: vi.fn(async (key: string, value: string, ttl?: number) => {
        data.set(key, { value, ttl });
      }),
      delete: vi.fn(async (key: string) => {
        data.delete(key);
      }),
    };

    const storageA = createAuthSecondaryStorage(cache, {
      databaseUrl: "postgresql://db.example/a",
      authSecret: "secret-a-long-enough-for-hmac-isolation",
    });
    const storageB = createAuthSecondaryStorage(cache, {
      databaseUrl: "postgresql://db.example/b",
      authSecret: "secret-b-long-enough-for-hmac-isolation",
    });

    await storageA.set("session-token", '{"session":{}}', 59.2);
    expect(await storageA.get("session-token")).toBe('{"session":{}}');
    expect(await storageB.get("session-token")).toBeNull();
    expect(cache.set).toHaveBeenCalledWith(
      expect.stringMatching(/^ba:v1:[0-9a-f]{64}:session-token$/),
      '{"session":{}}',
      60,
    );

    for (const key of data.keys()) {
      expect(key).not.toContain("postgresql://");
      expect(key).not.toContain("secret-");
    }

    await storageA.delete("session-token");
    expect(await storageA.get("session-token")).toBeNull();

    await storageA.set("once-key", "secret", 30);
    expect(await storageA.getAndDelete("once-key")).toBe("secret");
    expect(await storageA.getAndDelete("once-key")).toBeNull();

    expect(await storageA.increment("counter", 10)).toBe(1);
    expect(await storageA.increment("counter", 10)).toBe(2);
  });

  it("degrades safely to cache misses when Redis errors or times out", async () => {
    const broken = {
      get: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
      getAndDelete: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
      increment: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
      set: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
      delete: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    };
    const storage = createAuthSecondaryStorage(broken, {
      databaseUrl: "postgresql://db.example/kipivo",
      authSecret: "secret-long-enough-for-hmac-isolation",
    });

    await expect(storage.get("token")).resolves.toBeNull();
    await expect(storage.getAndDelete("token")).resolves.toBeNull();
    await expect(storage.increment("counter", 10)).resolves.toBe(1);
    await expect(storage.increment("counter", 10)).resolves.toBe(2);
    await expect(storage.set("token", "value", 60)).resolves.toBeUndefined();
    await expect(storage.delete("token")).resolves.toBeUndefined();

    const slow = {
      get: vi.fn(() => new Promise<string | null>(() => {})),
      getAndDelete: vi.fn(() => new Promise<string | null>(() => {})),
      increment: vi.fn(() => new Promise<number>(() => {})),
      set: vi.fn(() => new Promise<void>(() => {})),
      delete: vi.fn(() => new Promise<void>(() => {})),
    };
    const timedOut = createAuthSecondaryStorage(slow, {
      databaseUrl: "postgresql://db.example/kipivo",
      authSecret: "secret-long-enough-for-hmac-isolation",
      timeoutMs: 15,
    });
    await expect(timedOut.get("token")).resolves.toBeNull();
  });
});
