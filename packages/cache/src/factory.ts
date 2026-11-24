import { log } from "@kipivo/logger";
import { isIP } from "node:net";
import { Redis } from "ioredis";
import { parseRedisUrl } from "./env";
import { createSignalSubscriptions } from "./signals";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  msBeforeNext: number;
}

const rateLimitLua = `
local limit = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local ttl = redis.call("PTTL", KEYS[1])
if ttl <= 0 then
  redis.call("SET", KEYS[1], 1, "PX", windowMs)
  return { 1, 1, windowMs }
end
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
if current >= limit then
  return { 0, current, ttl }
end
local count = redis.call("INCR", KEYS[1])
return { 1, count, ttl }
`;

const getAndDeleteLua = `
local value = redis.call("GET", KEYS[1])
if value then
  redis.call("DEL", KEYS[1])
end
return value
`;

const incrementLua = `
local count = redis.call("INCR", KEYS[1])
local ttl = redis.call("PTTL", KEYS[1])
if count == 1 or ttl <= 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
return count
`;

type RateLimitRedis = Redis & {
  consumeRateLimit(key: string, max: number, windowMs: number): Promise<[number, number, number]>;
  getAndDeleteKey(key: string): Promise<string | null>;
  incrementKey(key: string, windowMs: number): Promise<number>;
};

const redisPrefix = "kipivo:";

export function createCache(connectionString: string) {
  const { url, username, password } = parseRedisUrl(connectionString);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const client = new Redis({
    host,
    port: url.port ? Number(url.port) : 6379,
    db: Number(url.pathname.slice(1)),
    username: username || undefined,
    password: password || undefined,
    tls: url.protocol === "rediss:" ? { servername: isIP(host) ? undefined : host } : undefined,
    keyPrefix: redisPrefix,
    lazyConnect: true,
    connectTimeout: 2_500,
    commandTimeout: 2_500,
    socketTimeout: 2_500,
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    retryStrategy: () => null,
  }) as RateLimitRedis;
  client.defineCommand("consumeRateLimit", { numberOfKeys: 1, lua: rateLimitLua });
  client.defineCommand("getAndDeleteKey", { numberOfKeys: 1, lua: getAndDeleteLua });
  client.defineCommand("incrementKey", { numberOfKeys: 1, lua: incrementLua });
  client.on("error", () =>
    log.error({ action: "redis.connection_failed", message: "Redis connection failed." }),
  );
  const signals = createSignalSubscriptions(client);

  let connecting: Promise<void> | undefined;
  let closed = false;

  async function connect() {
    if (closed) throw new Error("Redis cache is closed.");
    if (client.status === "ready") return;
    // Share the handshake, then allow a new attempt after a connection failure.
    connecting ??= client.connect().finally(() => {
      connecting = undefined;
    });
    await connecting;
  }

  async function get(key: string): Promise<string | null> {
    await connect();
    return client.get(key);
  }

  async function set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds !== undefined && (!Number.isSafeInteger(ttlSeconds) || ttlSeconds <= 0)) {
      throw new Error("Redis cache TTL must be a positive safe integer in seconds.");
    }
    await connect();
    if (ttlSeconds === undefined) {
      await client.set(key, value);
    } else {
      await client.set(key, value, "EX", ttlSeconds);
    }
  }

  return {
    get,
    set,
    async publishSignal(channel: string): Promise<void> {
      await connect();
      // ioredis keyPrefix applies to keys, so Pub/Sub channels are prefixed explicitly.
      await client.publish(`${redisPrefix}${channel}`, "");
    },
    subscribeSignal(channel: string, notify: () => void): Promise<() => void> {
      return signals.subscribe(`${redisPrefix}${channel}`, notify);
    },
    async getJson<T>(key: string): Promise<T | null> {
      const value = await get(key);
      return value === null ? null : (JSON.parse(value) as T);
    },
    async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
      if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds <= 0) {
        throw new Error("Redis cache TTL must be a positive safe integer in seconds.");
      }
      const json = JSON.stringify(value);
      if (json === undefined) throw new Error("Redis cache value must be JSON serializable.");
      await set(key, json, ttlSeconds);
    },
    async delete(key: string): Promise<void> {
      await connect();
      await client.del(key);
    },
    async getAndDelete(key: string): Promise<string | null> {
      await connect();
      return client.getAndDeleteKey(key);
    },
    async increment(key: string, ttlSeconds: number): Promise<number> {
      if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds <= 0) {
        throw new Error("Redis counter TTL must be a positive safe integer in seconds.");
      }
      await connect();
      return client.incrementKey(key, ttlSeconds * 1000);
    },
    async consumeRateLimit(
      key: string,
      { max, windowSeconds }: { max: number; windowSeconds: number },
    ): Promise<RateLimitResult> {
      if (!Number.isSafeInteger(max) || max <= 0) {
        throw new Error("Redis rate limit max must be a positive safe integer.");
      }
      if (!Number.isSafeInteger(windowSeconds) || windowSeconds <= 0) {
        throw new Error("Redis rate limit window must be a positive safe integer in seconds.");
      }
      await connect();
      const [allowed, count, ttl] = await client.consumeRateLimit(key, max, windowSeconds * 1000);
      return {
        allowed: allowed === 1,
        count,
        remaining: Math.max(0, max - count),
        msBeforeNext: Math.max(1, ttl),
      };
    },
    close(): void {
      if (closed) return;
      closed = true;
      signals.close();
      client.disconnect();
    },
  };
}

export type Cache = ReturnType<typeof createCache>;
