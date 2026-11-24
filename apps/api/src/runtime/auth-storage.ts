import type { AuthSecondaryStorage } from "@kipivo/auth/factory";
import type { Cache } from "@kipivo/cache/factory";
import { createHmac } from "node:crypto";

async function bestEffort<T>(operation: () => Promise<T>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<undefined>((resolve) => {
        timer = globalThis.setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export function createAuthSecondaryStorage(
  cache: Pick<Cache, "get" | "getAndDelete" | "increment" | "set" | "delete">,
  {
    databaseUrl,
    authSecret,
    timeoutMs = 250,
  }: { databaseUrl: string; authSecret: string; timeoutMs?: number },
): AuthSecondaryStorage {
  // Installations sharing Redis must not share cached sessions or verifications.
  const namespace = createHmac("sha256", authSecret).update(databaseUrl).digest("hex");
  const scoped = (key: string) => `ba:v1:${namespace}:${key}`;
  const fallbackCounters = new Map<string, { count: number; expiresAt: number }>();

  function incrementFallback(key: string, ttlSeconds: number) {
    const now = Date.now();
    const existing = fallbackCounters.get(key);
    if (!existing || existing.expiresAt <= now) {
      fallbackCounters.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }

  return {
    async get(key) {
      const value = await bestEffort(() => cache.get(scoped(key)), timeoutMs);
      return value ?? null;
    },
    async getAndDelete(key) {
      const value = await bestEffort(() => cache.getAndDelete(scoped(key)), timeoutMs);
      return value ?? null;
    },
    async increment(key, ttl) {
      const ttlSeconds = Math.max(1, Math.ceil(ttl));
      const count = await bestEffort(() => cache.increment(scoped(key), ttlSeconds), timeoutMs);
      return count ?? incrementFallback(key, ttlSeconds);
    },
    async set(key, value, ttl) {
      const ttlSeconds = ttl === undefined ? undefined : Math.max(1, Math.ceil(ttl));
      await bestEffort(() => cache.set(scoped(key), value, ttlSeconds), timeoutMs);
    },
    async delete(key) {
      await bestEffort(() => cache.delete(scoped(key)), timeoutMs);
    },
  };
}
