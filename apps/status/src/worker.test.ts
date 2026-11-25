import { expect, spyOn, test } from "bun:test";
import worker from "./worker";
import { SERVICE_IDS } from "./provider";

const statusRequest = new Request("https://status.example/api/status");

test("a scheduled check publishes a snapshot served without another provider request", async () => {
  const env = {
    UPTIMEROBOT_API_KEY: "test-read-only-key",
    STATUS_WEBSITE_MONITOR_ID: "1",
    STATUS_API_MONITOR_ID: "2",
    STATUS_DOCS_MONITOR_ID: "3",
    SNAPSHOTS: storage(),
  };
  const upstream = spyOn(globalThis, "fetch");
  try {
    for (const [id, status] of [
      [1, "UP"],
      [2, "DOWN"],
      [3, "PAUSED"],
    ]) {
      upstream.mockResolvedValueOnce(Response.json({ id, status, url: "https://private.example" }));
    }
    await worker.scheduled({}, env);
    const response = await worker.fetch(statusRequest, env);
    expect(await response.json()).toEqual({
      updatedAt: expect.any(String),
      stale: false,
      services: [
        { id: "website", state: "up" },
        { id: "api", state: "down" },
        { id: "docs", state: "paused" },
      ],
    });
    expect(upstream).toHaveBeenCalledTimes(3);
  } finally {
    upstream.mockRestore();
  }
});

function storage(updatedAt?: number) {
  const entries = new Map<string, string>();
  if (updatedAt !== undefined) {
    entries.set(
      "public-status:v1",
      JSON.stringify({
        updatedAt: new Date(updatedAt).toISOString(),
        services: SERVICE_IDS.map((id) => ({ id, state: "up" })),
      }),
    );
  }
  return {
    get: async (key: string) => entries.get(key) ?? null,
    put: async (key: string, next: string) => {
      entries.set(key, next);
    },
  };
}

test("the first visit reports unknown and never attempts collection", async () => {
  const response = await worker.fetch(statusRequest, { SNAPSHOTS: storage() });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    updatedAt: null,
    stale: true,
    services: SERVICE_IDS.map((id) => ({ id, state: "unknown" })),
  });
});

test("a snapshot ages into stale even if the schedule stops running", async () => {
  for (const [minutesAgo, stale] of [
    [1, false],
    [15, true],
  ] as const) {
    const time = Date.now() - minutesAgo * 60_000;
    const env = { SNAPSHOTS: storage(time) };
    const response = await worker.fetch(statusRequest, env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      updatedAt: new Date(time).toISOString(),
      stale,
      services: SERVICE_IDS.map((id) => ({ id, state: "up" })),
    });
  }
});

test("a failed collection immediately marks the recent snapshot as historical", async () => {
  const time = Date.now() - 60_000;
  const env = { SNAPSHOTS: storage(time) };
  await expect(worker.scheduled({}, env)).rejects.toThrow("UPTIMEROBOT_API_KEY");
  const response = await worker.fetch(statusRequest, env);
  expect(await response.json()).toEqual({
    updatedAt: new Date(time).toISOString(),
    stale: true,
    services: SERVICE_IDS.map((id) => ({ id, state: "up" })),
  });
});

test("storage failures return unavailable without disclosing the error", async () => {
  const response = await worker.fetch(statusRequest, {
    SNAPSHOTS: {
      ...storage(),
      get: async () => {
        throw new Error("private storage info");
      },
    },
  });
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    updatedAt: null,
    stale: true,
    services: SERVICE_IDS.map((id) => ({ id, state: "unknown" })),
  });
});

test("visitors cannot trigger collection", async () => {
  const env = { SNAPSHOTS: storage() };
  expect((await worker.fetch(new Request(statusRequest, { method: "POST" }), env)).status).toBe(
    405,
  );
  expect((await worker.fetch(new Request("https://status.example/api/refresh"), env)).status).toBe(
    404,
  );
});

test("snapshot storage separates each public page from v3 and other public pages", async () => {
  const snapshots = storage();
  const publicPage = { UPTIMEROBOT_STATUS_PAGE_ID: "testPage", SNAPSHOTS: snapshots };
  const upstream = spyOn(globalThis, "fetch");
  try {
    upstream.mockResolvedValueOnce(
      Response.json({ status: "ok", data: [], psp: { totalMonitors: 0 } }),
    );
    await worker.scheduled({}, publicPage);
    const online = await worker.fetch(statusRequest, publicPage);
    expect(await online.json()).toEqual({
      updatedAt: expect.any(String),
      sourceUrl: "https://stats.uptimerobot.com/testPage",
      stale: false,
      services: [],
    });

    const other = await worker.fetch(statusRequest, {
      UPTIMEROBOT_STATUS_PAGE_ID: "otherPage",
      SNAPSHOTS: snapshots,
    });
    expect(await other.json()).toEqual({
      updatedAt: null,
      sourceUrl: "https://stats.uptimerobot.com/otherPage",
      stale: true,
      services: [],
    });

    const authenticatedPage = {
      ...publicPage,
      UPTIMEROBOT_API_KEY: "v3-test-key",
    };
    const authenticatedSource = await worker.fetch(statusRequest, authenticatedPage);
    expect(await authenticatedSource.json()).toEqual({
      updatedAt: null,
      sourceUrl: "https://stats.uptimerobot.com/testPage",
      stale: true,
      services: [],
    });
    const privateSource = await worker.fetch(statusRequest, {
      ...authenticatedPage,
      STATUS_WEBSITE_MONITOR_ID: "1",
    });
    expect(await privateSource.json()).toEqual({
      updatedAt: null,
      stale: true,
      services: SERVICE_IDS.map((id) => ({ id, state: "unknown" })),
    });
  } finally {
    upstream.mockRestore();
  }
});
