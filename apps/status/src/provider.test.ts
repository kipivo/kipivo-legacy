import { expect, test } from "bun:test";
import { collectSnapshot, type ProviderEnv } from "./provider";

const env = {
  STATUS_WEBSITE_MONITOR_ID: "10",
  STATUS_API_MONITOR_ID: "20",
  STATUS_DOCS_MONITOR_ID: "30",
  UPTIMEROBOT_API_KEY: "test-read-only-token",
};

const monitorEndpoint = "https://api.uptimerobot.com/v3/monitors/";

function responseFor(url: string, status: string) {
  return Response.json({
    id: Number(url.slice(monitorEndpoint.length)),
    status,
    url: "https://private-monitor.example",
    httpPassword: "private-monitor-password",
  });
}

test("reads exactly the selected monitors and projects only public fields", async () => {
  const requests: string[] = [];
  const snapshot = await collectSnapshot(
    env,
    async (url, options) => {
      requests.push(url);
      expect(options.method).toBe("GET");
      expect(options.redirect).toBe("manual");
      expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-read-only-token");
      return responseFor(url, url.endsWith("/10") ? "UP" : url.endsWith("/20") ? "DOWN" : "PAUSED");
    },
    new Date("2026-01-02T03:04:05Z"),
  );

  expect(requests).toEqual([
    `${monitorEndpoint}10`,
    `${monitorEndpoint}20`,
    `${monitorEndpoint}30`,
  ]);
  expect(snapshot).toEqual({
    updatedAt: "2026-01-02T03:04:05.000Z",
    services: [
      { id: "website", state: "up" },
      { id: "api", state: "down" },
      { id: "docs", state: "paused" },
    ],
  });
});

test("publishes starting monitors and suspected downtime as pending", async () => {
  const snapshot = await collectSnapshot(env, async (url) =>
    responseFor(url, url.endsWith("/10") ? "STARTED" : "LOOKS_DOWN"),
  );
  expect(snapshot.services.map(({ state }) => state)).toEqual(["pending", "pending", "pending"]);
});

test("validates all bindings before calling UptimeRobot", async () => {
  const fetcher = async () => {
    throw new Error("Unexpected fetch");
  };
  const invalidEnvs: ProviderEnv[] = [
    { ...env, UPTIMEROBOT_API_KEY: " " },
    { ...env, STATUS_DOCS_MONITOR_ID: undefined },
    { ...env, STATUS_DOCS_MONITOR_ID: "../30" },
    { ...env, STATUS_API_MONITOR_ID: "0" },
    { ...env, STATUS_API_MONITOR_ID: env.STATUS_DOCS_MONITOR_ID },
    { ...env, STATUS_DOCS_MONITOR_ID: "9007199254740993" },
  ];

  for (const invalidEnv of invalidEnvs) {
    await expect(collectSnapshot(invalidEnv, fetcher)).rejects.toThrow(/required|numeric|distinct/);
  }
});

test("rejects the entire snapshot when one monitor request fails", async () => {
  const failures = [
    () => new Response("secret upstream body", { status: 429 }),
    () => new Response("invalid JSON"),
    () => Response.json({ id: 20, status: "UNRECOGNIZED_STATUS" }),
    () => Response.json({ id: 20 }),
    () => Response.json({ id: 100, status: "UP" }),
    () => {
      throw new Error("secret transport error");
    },
  ];

  for (const fail of failures) {
    await expect(
      collectSnapshot(env, async (url) => (url.endsWith("/20") ? fail() : responseFor(url, "UP"))),
    ).rejects.toThrow(/^Could not read UptimeRobot status for api$/);
  }
});

test("reads one public page without credentials and projects the published history", async () => {
  const requests: string[] = [];
  const sourceUrl = "https://stats.uptimerobot.com/testPage";
  const report = await collectSnapshot(
    { UPTIMEROBOT_STATUS_PAGE_ID: "testPage" },
    async (url, options) => {
      requests.push(url);
      expect(new Headers(options.headers).has("Authorization")).toBe(false);
      expect(options.redirect).toBe("manual");
      if (url.includes("/api/getMonitor/")) return new Response(null, { status: 503 });
      return Response.json({
        status: "ok",
        psp: { totalMonitors: 1, timezone: "+08:00" },
        data: [
          {
            monitorId: 123,
            name: "Public monitor",
            url: "https://private-monitor.example",
            statusClass: "success",
            "30dRatio": { label: "excellent", ratio: "99.750" },
            "90dRatio": { label: "excellent", ratio: "99.500" },
            dailyRatios: [
              { date: "2026-01-01", ratio: "0.000", label: "black" },
              { date: "2026-01-02", ratio: "0.000", label: "poor" },
              { date: "2026-01-03", ratio: "100.000", label: "excellent" },
            ],
          },
        ],
      });
    },
    new Date("2026-01-02T16:10:00Z"),
  );
  expect(requests).toEqual([publicEndpoint, publicDetailEndpoint(123)]);
  expect(report).toEqual({
    updatedAt: "2026-01-02T16:10:00.000Z",
    sourceUrl,
    services: [
      {
        id: "123",
        name: "Public monitor",
        state: "up",
        detailUrl: `${sourceUrl}/123`,
        uptime: 99.5,
        uptime30d: 99.75,
        history: [
          { date: "2026-01-01", uptime: null },
          { date: "2026-01-02", uptime: 0 },
          { date: "2026-01-03", uptime: 100 },
        ],
      },
    ],
  });
});

test("explicit monitor IDs select private v3 even when a public page is configured", async () => {
  const publicPage = { UPTIMEROBOT_STATUS_PAGE_ID: "testPage" };
  await expect(
    collectSnapshot({ ...publicPage, STATUS_WEBSITE_MONITOR_ID: "10" }, async () => {
      throw new Error("Unexpected fetch");
    }),
  ).rejects.toThrow("UPTIMEROBOT_API_KEY is required");

  const report = await collectSnapshot({ ...env, ...publicPage }, async (url) => {
    expect(new URL(url).origin).toBe("https://api.uptimerobot.com");
    return responseFor(url, "UP");
  });
  expect(report.sourceUrl).toBeUndefined();
});

const publicPage = { UPTIMEROBOT_STATUS_PAGE_ID: "testPage" };
const publicEndpoint = "https://stats.uptimerobot.com/api/getMonitorList/testPage";

function publicDetailEndpoint(id: number, region = "_default") {
  return `https://stats.uptimerobot.com/api/getMonitor/testPage?m=${id}&region=${region}`;
}

function publicMonitor(monitorId: number, date = "2024-02-29") {
  const ratio = { ratio: "100.000", label: "excellent" };
  return {
    monitorId,
    name: `Monitor ${monitorId}`,
    statusClass: "success",
    "30dRatio": ratio,
    "90dRatio": ratio,
    dailyRatios: [{ ...ratio, date }],
  };
}

function publicPageResponse(totalMonitors: number, data: unknown[]) {
  return Response.json({ status: "ok", psp: { totalMonitors }, data });
}

const authenticatedPage = { ...publicPage, UPTIMEROBOT_API_KEY: "test-token" };
const monitorList = "https://api.uptimerobot.com/v3/monitors?limit=200";

test("v3 updates only published monitors while keeping public names, order and history", async () => {
  const requests: string[] = [];
  const report = await collectSnapshot(authenticatedPage, async (url, options) => {
    requests.push(url);
    const credentials = new Headers(options.headers).get("Authorization");
    if (url.includes("/api/getMonitor/")) {
      expect(credentials).toBeNull();
      return new Response(null, { status: 503 });
    }
    if (url === publicEndpoint) {
      expect(credentials).toBeNull();
      return publicPageResponse(2, [publicMonitor(2), publicMonitor(1)]);
    }
    expect(credentials).toBe("Bearer test-token");
    expect(options.redirect).toBe("manual");
    if (url === monitorList) {
      return Response.json({
        data: [
          { id: 1, status: "PAUSED", friendlyName: "private" },
          { id: 3, status: "DOWN" },
        ],
        nextLink: "https://untrusted.example/monitors?cursor=10",
      });
    }
    return Response.json({ data: [{ id: 2, status: "DOWN", httpPassword: "private" }] });
  });
  expect(requests).toEqual([
    publicEndpoint,
    monitorList,
    monitorList + "&cursor=10",
    publicDetailEndpoint(2),
    publicDetailEndpoint(1),
  ]);
  expect(report.services.map(({ id, state, name }) => [id, state, name])).toEqual([
    ["2", "down", "Monitor 2"],
    ["1", "paused", "Monitor 1"],
  ]);
  expect(JSON.stringify(report)).not.toContain("private");
  expect(report.services[0]?.history).toEqual([{ date: "2024-02-29", uptime: 100 }]);
  expect(report.sourceUrl).toBe("https://stats.uptimerobot.com/testPage");
});

test("failed v3 collections never report public-feed states as fresh", async () => {
  const failures = [
    () => new Response(null, { status: 401 }),
    () => new Response(null, { status: 429 }),
    () => Response.json({ data: [] }),
    () => Response.json({ data: [{ id: 1, status: "NEW" }] }),
    () => Response.json({ data: [{ id: 2 }], nextLink: "?cursor=1" }),
  ];
  for (const failure of failures) {
    await expect(
      collectSnapshot(authenticatedPage, async (url) =>
        url === publicEndpoint ? publicPageResponse(1, [publicMonitor(1)]) : failure(),
      ),
    ).rejects.toThrow("Could not read published monitor states from UptimeRobot v3");
  }
  const empty = await collectSnapshot(authenticatedPage, async (url) => {
    expect(url).toBe(publicEndpoint);
    return publicPageResponse(0, []);
  });
  expect(empty.services).toEqual([]);
});

test("follows the public feed pagination only until the full monitor list has arrived", async () => {
  const requests: string[] = [];
  const report = await collectSnapshot(publicPage, async (url, options) => {
    requests.push(url);
    expect(new Headers(options.headers).has("Authorization")).toBe(false);
    if (url.includes("/api/getMonitor/")) return new Response(null, { status: 503 });
    return publicPageResponse(3, [publicMonitor(requests.length)]);
  });
  expect(requests).toEqual([
    publicEndpoint,
    `${publicEndpoint}?page=2`,
    `${publicEndpoint}?page=3`,
    publicDetailEndpoint(1),
    publicDetailEndpoint(2),
    publicDetailEndpoint(3),
  ]);
  expect(report.services.map(({ id }) => id)).toEqual(["1", "2", "3"]);
  expect(report.services[0]?.history).toEqual([{ date: "2024-02-29", uptime: 100 }]);
});

test("rejects the whole collection for inconsistent, empty, duplicate or invalid later pages", async () => {
  const failures = [
    () => publicPageResponse(3, [publicMonitor(2)]),
    () => publicPageResponse(2, []),
    () => publicPageResponse(2, [publicMonitor(1)]),
    () => publicPageResponse(2, [publicMonitor(2, "2023-02-29")]),
    () => publicPageResponse(2, [publicMonitor(2, "2026-13-01")]),
    () => publicPageResponse(2, [publicMonitor(2), publicMonitor(3)]),
    () => new Response(null, { status: 503 }),
  ];
  for (const fail of failures) {
    const requests: string[] = [];
    await expect(
      collectSnapshot(publicPage, async (url) => {
        requests.push(url);
        return url === publicEndpoint ? publicPageResponse(2, [publicMonitor(1)]) : fail();
      }),
    ).rejects.toThrow("Could not read UptimeRobot public status page");
    expect(requests).toEqual([publicEndpoint, `${publicEndpoint}?page=2`]);
  }
});

test("bounds public pagination if the feed keeps claiming more monitors", async () => {
  let count = 0;
  await expect(
    collectSnapshot(publicPage, async () => publicPageResponse(1000, [publicMonitor(++count)])),
  ).rejects.toThrow("Could not read UptimeRobot public status page");
  expect(count).toBe(20);
});

test("collects public detail and inspects authenticated statistics only for published reports", async () => {
  const now = new Date("2026-11-25T04:00:00Z");
  const requests: string[] = [];
  const report = await collectSnapshot(
    authenticatedPage,
    async (url, options) => {
      requests.push(url);
      const auth = new Headers(options.headers).get("Authorization");
      if (url === publicEndpoint)
        return publicPageResponse(2, [publicMonitor(1), publicMonitor(2)]);
      if (url === monitorList) {
        return Response.json({
          data: [
            { id: 1, status: "UP" },
            { id: 2, status: "UP" },
            { id: 3, status: "DOWN" },
          ],
        });
      }
      if (url === publicDetailEndpoint(1)) {
        expect(auth).toBeNull();
        return Response.json({
          status: "ok",
          monitor: {
            ...publicMonitor(1),
            "1dRatio": { ratio: "98.000", label: "good" },
            "7dRatio": { ratio: "0.000", label: "black" },
            checkInterval: "Checked every 5 minutes",
            responseTimes: [],
            responseTimeStats: { avg_response_time: 112 },
            logs: [
              {
                label: "started",
                dateGMTISO: "2026-11-25T03:00:00+01:00",
                reason: "private-reason",
              },
              { label: "down", dateGMTISO: "not a date" },
              { label: "private-event", dateGMTISO: "2026-11-25T03:00:00Z" },
            ],
          },
        });
      }
      if (url === publicDetailEndpoint(2)) {
        return Response.json({
          status: "ok",
          monitor: { ...publicMonitor(2), url: "private-url" },
        });
      }

      expect(auth).toBe("Bearer test-token");
      const request = new URL(url);
      expect(request.origin).toBe("https://api.uptimerobot.com");
      expect(request.searchParams.get("to")).toBe(now.toISOString());
      if (request.pathname === "/v3/monitors/1/stats/response-time") {
        expect(request.searchParams.get("from")).toBe("2026-11-23T04:00:00.000Z");
        expect(request.searchParams.get("includeTimeSeries")).toBe("true");
        return Response.json({
          from: "2026-11-24T05:00:00Z",
          to: now.toISOString(),
          summary: { min: 90, avg: 112, max: 150 },
          time_series: [
            { timestamp: "2026-11-25T03:20:00Z", value: 150, original: "private-point" },
            { timestamp: "2026-11-24T04:10:00Z", value: 80 },
            { timestamp: "2026-11-25T03:10:00Z", value: 90 },
          ],
        });
      }
      expect(request.pathname).toBe("/v3/monitors/1/stats/uptime");
      expect(request.searchParams.get("from")).toBe("2026-10-26T04:00:00.000Z");
      return Response.json({
        from: "2026-10-26T04:00:00Z",
        to: now.toISOString(),
        uptime: 99.2,
        total_downtime_seconds: 20_736,
        incident_count: 2,
        mtbf: 200_000,
        logs: [{ details: "private-incident" }],
      });
    },
    now,
  );
  expect(requests).toHaveLength(6);
  expect(JSON.stringify(report)).not.toContain("private");
  expect(report.services[0]).toMatchObject({
    checkIntervalSeconds: 300,
    uptime24h: 98,
    uptime7d: null,
    events: [{ timestamp: "2026-11-25T02:00:00.000Z", type: "started" }],
    responseTime: {
      from: "2026-11-24T05:00:00.000Z",
      to: now.toISOString(),
      averageMs: 112,
      minMs: 90,
      maxMs: 150,
      points: [
        { timestamp: "2026-11-25T03:10:00.000Z", ms: 90 },
        { timestamp: "2026-11-25T03:20:00.000Z", ms: 150 },
      ],
    },
    reliability: {
      from: "2026-10-26T04:00:00.000Z",
      to: now.toISOString(),
      uptime: 99.2,
      downtimeSeconds: 20_736,
      incidentCount: 2,
      meanTimeBetweenFailuresSeconds: 200_000,
    },
  });
  expect(report.services[1]?.responseTime).toBeUndefined();
  expect(report.services[1]?.reliability).toBeUndefined();
});

test("an optional statistics failure preserves current status and independent detail", async () => {
  const report = await collectSnapshot(authenticatedPage, async (url) => {
    if (url === publicEndpoint) return publicPageResponse(1, [publicMonitor(1)]);
    if (url === monitorList) return Response.json({ data: [{ id: 1, status: "DOWN" }] });
    if (url === publicDetailEndpoint(1)) {
      return Response.json({
        status: "ok",
        monitor: { ...publicMonitor(1), logs: [], responseTimes: [], responseTimeStats: {} },
      });
    }
    if (url.includes("/stats/uptime?")) return new Response("private-error", { status: 429 });
    return Response.json({
      from: "2026-11-24T04:00:00Z",
      to: "2026-11-25T04:00:00Z",
      summary: { min: 100, avg: 100, max: 100 },
      time_series: [{ timestamp: "2026-11-24T12:00:00Z", value: 100 }],
    });
  });
  expect(report.services[0]?.state).toBe("down");
  expect(report.services[0]?.events).toEqual([]);
  expect(report.services[0]?.responseTime?.points).toHaveLength(1);
  expect(report.services[0]?.reliability).toBeUndefined();
});

test("uses the public chart's dated window and timezone without an API key", async () => {
  const requests: string[] = [];
  const report = await collectSnapshot(
    publicPage,
    async (url, options) => {
      expect(new Headers(options.headers).has("Authorization")).toBe(false);
      if (url === publicEndpoint) return publicPageResponse(1, [publicMonitor(1)]);
      requests.push(url);
      if (url === publicDetailEndpoint(1, "eu")) return new Response(null, { status: 503 });
      const ms = url === publicDetailEndpoint(1, "na") ? 160 : 405;
      return Response.json(
        {
          status: "ok",
          timezone: "+08:00",
          monitor: {
            monitorId: 1,
            regions: ["na", "eu", "na", "unknown"],
            responseTimeStats: {
              avg_response_time: ms,
              min_response_time: ms,
              max_response_time: ms,
              total_requests: 1,
            },
            responseTimes: [{ datetime: "November 25, 2026, 11:18", value: ms }],
          },
        },
        { headers: { Date: "Wed, 25 Nov 2026 03:45:41 GMT" } },
      );
    },
    new Date("2026-11-25T04:00:00Z"),
  );
  expect(requests).toEqual([
    publicDetailEndpoint(1),
    publicDetailEndpoint(1, "na"),
    publicDetailEndpoint(1, "eu"),
  ]);
  expect(report.services[0]?.responseTime).toEqual({
    from: "2026-11-23T03:45:41.000Z",
    to: "2026-11-25T03:45:41.000Z",
    averageMs: 405,
    maxMs: 405,
    minMs: 405,
    points: [{ timestamp: "2026-11-25T03:18:00.000Z", ms: 405 }],
    regions: [
      {
        id: "na",
        name: "North America",
        from: "2026-11-23T03:45:41.000Z",
        to: "2026-11-25T03:45:41.000Z",
        averageMs: 160,
        maxMs: 160,
        minMs: 160,
        points: [{ timestamp: "2026-11-25T03:18:00.000Z", ms: 160 }],
      },
    ],
  });
});

test("uses one authenticated response-time request and publishes only public regions", async () => {
  const now = new Date("2026-11-25T04:00:00Z");
  const requests: string[] = [];
  const stats = (ms: number) => ({
    from: "2026-11-23T04:00:00.000Z",
    to: now.toISOString(),
    summary: { min: ms, avg: ms, max: ms },
    time_series: [{ timestamp: "2026-11-23T05:00:00Z", value: ms }],
  });
  const report = await collectSnapshot(
    authenticatedPage,
    async (url, options) => {
      if (url === publicEndpoint) return publicPageResponse(1, [publicMonitor(1)]);
      if (url === monitorList) return Response.json({ data: [{ id: 1, status: "UP" }] });
      if (url === publicDetailEndpoint(1)) {
        return Response.json({
          status: "ok",
          monitor: { monitorId: 1, regions: ["na"], responseTimes: [], responseTimeStats: {} },
        });
      }
      const request = new URL(url);
      requests.push(request.pathname);
      expect(request.origin).toBe("https://api.uptimerobot.com");
      expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");
      expect(Object.fromEntries(request.searchParams)).toEqual({
        from: "2026-11-23T04:00:00.000Z",
        to: now.toISOString(),
        includeTimeSeries: "true",
      });
      return Response.json({ all: stats(370), na: stats(350), eu: stats(390) });
    },
    now,
  );
  expect(requests).toEqual(["/v3/monitors/1/stats/response-time/all"]);
  expect(report.services[0]?.responseTime).toMatchObject({
    averageMs: 370,
    points: [{ timestamp: "2026-11-23T05:00:00.000Z", ms: 370 }],
    regions: [{ id: "na", name: "North America", averageMs: 350 }],
  });
  expect(report.services[0]?.responseTime?.regions).toHaveLength(1);
});

test("rotates detail requests and retains only recent metadata for monitors still published", async () => {
  const now = new Date("2026-11-25T04:00:00Z");
  const requested: number[] = [];
  let published = [1, 2, 3, 4, 5];
  const fetcher: Parameters<typeof collectSnapshot>[1] = async (url) => {
    if (url === publicEndpoint)
      return publicPageResponse(
        published.length,
        published.map((id) => publicMonitor(id)),
      );
    const monitorId = Number(new URL(url).searchParams.get("m"));
    requested.push(monitorId);
    return Response.json({
      status: "ok",
      monitor: { monitorId, checkInterval: "Checked every 5 minutes" },
    });
  };
  const first = await collectSnapshot(publicPage, fetcher, now);
  expect(requested).toEqual([1, 2, 3, 4]);
  requested.length = 0;
  const second = await collectSnapshot(
    publicPage,
    fetcher,
    new Date(now.getTime() + 300_000),
    first,
  );
  expect(requested).toEqual([5]);
  expect(second.services.map(({ checkIntervalSeconds }) => checkIntervalSeconds)).toEqual(
    Array(5).fill(300),
  );
  expect(second.services[0]?.detailsUpdatedAt).toBe(first.updatedAt);
  expect(second.services[4]?.detailsUpdatedAt).toBe(second.updatedAt);

  published = [2, 3, 4, 5, 6];
  const later = await collectSnapshot(
    publicPage,
    fetcher,
    new Date(now.getTime() + 1_500_000),
    second,
  );
  expect(later.services.map(({ id, checkIntervalSeconds }) => [id, checkIntervalSeconds])).toEqual([
    ["2", undefined],
    ["3", undefined],
    ["4", undefined],
    ["5", undefined],
    ["6", 300],
  ]);
});
