import { randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { createApiClient } from "@kipivo/orpc/client";
import { createCache } from "@kipivo/cache/factory";
import { createObjectStorage } from "@kipivo/storage/factory";
import type { APIRequestContext } from "@playwright/test";
import { availablePort, healthy, launch, launchBuiltApi, repoRoot } from "../../fixtures/process";
import { expect, test } from "../../fixtures/resources";

async function expectBuiltApi(request: APIRequestContext, env?: NodeJS.ProcessEnv) {
  const port = await availablePort();
  const origin = `http://127.0.0.1:${port}`;
  const api = launchBuiltApi(port, env);
  try {
    await api.waitFor(() => healthy(origin));
    const health = await request.get(`${origin}/healthz`);
    expect(health.status()).toBe(200);
    expect(await health.text()).toBe("ok");
    expect(await createApiClient(origin).system.ping()).toEqual({ ok: true });
    expect((await request.get(`${origin}/readyz`)).status()).toBe(503);
  } finally {
    await api.stop();
  }
}

test("Redis persists JSON and returns misses after deletion and expiry", async ({ redisUrl }) => {
  const cache = createCache(redisUrl);
  const key = randomUUID();
  const payload = { enabled: false, count: 0, values: ["中文", null] };
  try {
    expect(await cache.getJson(key)).toBeNull();
    await cache.setJson(key, payload, 30);
    expect(await cache.getJson<typeof payload>(key)).toEqual(payload);
    await cache.delete(key);
    expect(await cache.getJson(key)).toBeNull();

    const rawKey = `raw:${randomUUID()}`;
    await cache.set(rawKey, "session-payload", 30);
    expect(await cache.get(rawKey)).toBe("session-payload");
    expect(await cache.getAndDelete(rawKey)).toBe("session-payload");
    expect(await cache.get(rawKey)).toBeNull();

    const counterKey = `counter:${randomUUID()}`;
    expect(await cache.increment(counterKey, 30)).toBe(1);
    expect(await cache.increment(counterKey, 30)).toBe(2);
    await cache.delete(counterKey);

    await cache.setJson(key, payload, 2);
    expect(await cache.getJson<typeof payload>(key)).toEqual(payload);
    await expect.poll(() => cache.getJson(key), { timeout: 5_000 }).toBeNull();

    const rateKey = `rate:${randomUUID()}`;
    const first = await cache.consumeRateLimit(rateKey, { max: 2, windowSeconds: 2 });
    const second = await cache.consumeRateLimit(rateKey, { max: 2, windowSeconds: 2 });
    const third = await cache.consumeRateLimit(rateKey, { max: 2, windowSeconds: 2 });
    expect(first).toMatchObject({ allowed: true, count: 1, remaining: 1 });
    expect(second).toMatchObject({ allowed: true, count: 2, remaining: 0 });
    expect(third).toMatchObject({ allowed: false, count: 2, remaining: 0 });
    expect(third.msBeforeNext).toBeGreaterThan(0);
    await expect
      .poll(
        async () => (await cache.consumeRateLimit(rateKey, { max: 2, windowSeconds: 2 })).allowed,
        {
          timeout: 5_000,
        },
      )
      .toBe(true);
  } finally {
    await cache.close();
  }
});

test("Redis signals reach other cache instances and stop with their subscription or cache", async ({
  redisUrl,
}) => {
  const publisher = createCache(redisUrl);
  const subscriber = createCache(redisUrl);
  const name = `signals:${randomUUID()}`;
  const checkpoint = `${name}:checkpoint`;
  const other = `${name}:other`;
  const events: string[] = [];
  const notify = () => events.push("signal");

  try {
    const [stopFirst, stopSecond] = await Promise.all([
      subscriber.subscribeSignal(name, notify),
      subscriber.subscribeSignal(name, notify),
      subscriber.subscribeSignal(checkpoint, () => events.push("checkpoint")),
    ]);

    await publisher.publishSignal(name);
    await expect.poll(() => [...events]).toEqual(["signal", "signal"]);

    stopFirst();
    stopFirst();
    await publisher.publishSignal(other);
    await publisher.publishSignal(name);
    await publisher.publishSignal(checkpoint);
    await expect.poll(() => [...events]).toEqual(["signal", "signal", "signal", "checkpoint"]);

    stopSecond();
    await publisher.publishSignal(name);
    await publisher.publishSignal(checkpoint);
    await expect
      .poll(() => [...events])
      .toEqual(["signal", "signal", "signal", "checkpoint", "checkpoint"]);

    const stopReplacement = await subscriber.subscribeSignal(name, () =>
      events.push("replacement"),
    );
    // This instance can publish on its normal connection while listening on the dedicated one.
    await subscriber.publishSignal(name);
    await expect.poll(() => events.at(-1)).toBe("replacement");

    subscriber.close();
    stopReplacement();
    await expect(subscriber.subscribeSignal(name, notify)).rejects.toThrow("Redis cache is closed");
    await expect(subscriber.publishSignal(name)).rejects.toThrow("Redis cache is closed");
    await publisher.subscribeSignal(checkpoint, () => events.push("other cache"));
    await publisher.publishSignal(name);
    await publisher.publishSignal(checkpoint);
    await expect.poll(() => events.slice(-2)).toEqual(["replacement", "other cache"]);
  } finally {
    subscriber.close();
    publisher.close();
  }
});

test("Redis accepts explicit settings and the shared cache reads the environment", async ({
  redisUrl,
}) => {
  const probe = launch(
    [
      "--no-env-file",
      "-e",
      `import assert from "node:assert/strict";
import { createCache } from "@kipivo/cache/factory";

createCache(process.env.TEST_REDIS_URL).close();
process.env.REDIS_URL = process.env.TEST_REDIS_URL;

const { cache } = await import("@kipivo/cache");
assert.ok(cache);
const key = crypto.randomUUID();
try {
  await cache.setJson(key, { ok: true }, 30);
  assert.deepEqual(await cache.getJson(key), { ok: true });
} finally {
  cache.close();
}`,
    ],
    join(repoRoot, "tests/e2e"),
    {
      REDIS_URL: "invalid-redis-config",
      TEST_REDIS_URL: redisUrl,
    },
  );
  try {
    const { code, output } = await probe.waitForExit();
    expect(code, output).toBe(0);
  } finally {
    await probe.stop();
  }
});

test("disposing S3 cancels a pending read without shutting down other clients", async () => {
  let started!: () => void;
  const reading = new Promise<void>((resolve) => {
    started = resolve;
  });
  const server = createHttpServer((req, res) => {
    if (req.url?.endsWith("/slow")) {
      res.write("partial");
      started();
    } else {
      res.end("ok");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server port");
    const settings = {
      endpoint: `http://127.0.0.1:${address.port}`,
      bucket: "test",
      region: "us-east-1",
      accessKeyId: "test",
      secretAccessKey: "test",
    };
    const first = createObjectStorage(settings);
    const second = createObjectStorage(settings);
    try {
      const pending = expect(first.read("slow")).rejects.toMatchObject({ name: "AbortError" });
      await reading;
      await first.dispose();
      await pending;
      await expect(first.read("next")).rejects.toMatchObject({ name: "AbortError" });
      await expect(first.presignRead("next")).rejects.toMatchObject({ name: "AbortError" });
      expect(new TextDecoder().decode((await second.read("next"))!)).toBe("ok");
      const abort = new AbortController();
      const object = await second.readStream("slow", { signal: abort.signal });
      const stream = expect(new Response(object!.body).text()).rejects.toMatchObject({
        name: "AbortError",
      });
      abort.abort();
      await stream;
      expect(new TextDecoder().decode((await second.read("next"))!)).toBe("ok");
    } finally {
      await Promise.all([first.dispose(), second.dispose()]);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("built API serves health and ping without optional resources", async ({ request }) => {
  await expectBuiltApi(request);
});

test("built API serves health and ping with only Redis", async ({ request, redisUrl }) => {
  await expectBuiltApi(request, { REDIS_URL: redisUrl });
});

test("built API rejects partial S3 configuration at startup", async () => {
  const api = launchBuiltApi(await availablePort(), { S3_BUCKET: "kipivo-e2e" });
  try {
    const { code, output } = await api.waitForExit();
    expect(code).toBe(1);
    expect(output).toContain("S3_ENDPOINT");
    expect(output).toContain("S3_SECRET_ACCESS_KEY");
  } finally {
    await api.stop();
  }
});
