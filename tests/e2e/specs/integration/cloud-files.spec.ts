import { createHmac, randomUUID } from "node:crypto";
import { join } from "node:path";
import { createCache } from "@kipivo/cache/factory";
import { createDatabase } from "@kipivo/db/factory";
import { runMigrations } from "@kipivo/db/migrate";
import { createObjectStorage } from "@kipivo/storage/factory";
import { createTestDatabase } from "../../fixtures/database";
import { availablePorts, launchBuiltApi, repoRoot } from "../../fixtures/process";
import { expect, test } from "../../fixtures/resources";

test("file cleanup fences expired claims and recovers through Redis wake-ups and polling", async ({
  redisUrl,
  objectStorageSettings,
}, testInfo) => {
  testInfo.setTimeout(90_000);
  const database = await createTestDatabase();
  const db = createDatabase(database.url);
  const other = createDatabase(database.url);
  const sql = db.db.$client;
  const storage = createObjectStorage(objectStorageSettings);
  const cache = createCache(redisUrl);
  const secret = randomUUID();
  const token = randomUUID();
  const processes: ReturnType<typeof launchBuiltApi>[] = [];
  const [firstPort, secondPort, unusedPort] = await availablePorts(3);
  const channel =
    "jobs:v1:" + createHmac("sha256", secret).update(database.url).digest("hex") + ":file_delete";

  async function start(port: number, redis: string) {
    const origin = `http://127.0.0.1:${port}`;
    const api = launchBuiltApi(port, {
      DATABASE_URL: database.url,
      AUTH_URL: `http://127.0.0.1:${firstPort}`,
      AUTH_SECRET: secret,
      REDIS_URL: redis,
      METRICS_TOKEN: token,
      S3_ENDPOINT: objectStorageSettings.endpoint,
      S3_REGION: objectStorageSettings.region,
      S3_BUCKET: objectStorageSettings.bucket,
      S3_ACCESS_KEY_ID: objectStorageSettings.accessKeyId,
      S3_SECRET_ACCESS_KEY: objectStorageSettings.secretAccessKey,
    });
    processes.push(api);
    await api.waitFor(async () => (await fetch(origin + "/readyz")).ok);
    return origin;
  }

  async function seed() {
    const key = "files/" + randomUUID();
    await storage.write(key, new Uint8Array([1, 2, 3]));
    await sql`insert into pending_file_deletion (storage_key) values (${key})`;
    return key;
  }

  async function metrics(origin: string) {
    const response = await fetch(origin + "/metrics", {
      headers: { Authorization: "Bearer " + token },
    });
    expect(response.status).toBe(200);
    return response.text();
  }

  try {
    await runMigrations(database.url, join(repoRoot, "packages/db/drizzle"));
    const firstKey = await seed();
    const oldToken = randomUUID();
    const [a, b] = await Promise.all([
      db.repositories.files.claimPendingDeletions(1, oldToken),
      other.repositories.files.claimPendingDeletions(1, oldToken),
    ]);
    expect([...a, ...b]).toEqual([{ key: firstKey }]);

    // Move the abandoned lease forward in time without sleeping through the two-minute lease.
    await sql`update pending_file_deletion set available_at = now() where storage_key = ${firstKey}`;
    const newToken = randomUUID();
    expect(await other.repositories.files.claimPendingDeletions(1, newToken)).toEqual([
      { key: firstKey },
    ]);
    expect(await db.repositories.files.completePendingDeletion(firstKey, oldToken)).toBe(false);
    expect(await db.repositories.files.retryPendingDeletion(firstKey, oldToken)).toBe(false);
    expect(await other.repositories.files.retryPendingDeletion(firstKey, newToken)).toBe(true);
    expect(await db.repositories.files.claimPendingDeletions(1, randomUUID())).toEqual([]);
    const origins = await Promise.all([start(firstPort!, redisUrl), start(secondPort!, redisUrl)]);
    await sql`update pending_file_deletion set available_at = now() where storage_key = ${firstKey}`;
    await expect
      .poll(async () => {
        await cache.publishSignal(channel);
        return storage.stat(firstKey);
      })
      .toBeNull();
    await expect
      .poll(async () => {
        const samples = await Promise.all(origins.map(metrics));
        const counter =
          /kipivo_background_job_results_total\{worker="file_delete",outcome="succeeded"\} (\d+)/;
        return samples.reduce(
          (total, sample) => total + Number(sample.match(counter)?.[1] ?? 0),
          0,
        );
      })
      .toBe(1);

    await Promise.all(processes.map((process) => process.stop()));
    // With Redis unavailable, a new API process must discover work committed after it started.
    const recovered = await start(firstPort!, `redis://127.0.0.1:${unusedPort}`);
    const secondKey = await seed();
    await expect.poll(() => storage.stat(secondKey), { timeout: 25_000 }).toBeNull();
    await expect
      .poll(() => metrics(recovered))
      .toContain('kipivo_background_queue_oldest_seconds{worker="file_delete"} 0');
  } finally {
    await Promise.all(processes.map((process) => process.stop()));
    cache.close();
    storage.dispose();
    await Promise.all([db.close(), other.close()]);
    await database.drop();
  }
});
