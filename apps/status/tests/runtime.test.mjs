import { test } from "bun:test";
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

test("the Workers runtime collects, preserves and restores a snapshot", async () => {
  const build = await Bun.build({ entrypoints: ["src/worker.ts"], target: "browser" });
  assert.ok(build.success);
  const script = await build.outputs[0].text();
  let redirectApiMonitor = false;
  const contacted = [];
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script,
      cf: false,
      compatibilityDate: "2026-11-01",
      kvNamespaces: ["SNAPSHOTS"],
      bindings: {
        UPTIMEROBOT_API_KEY: "runtime-test",
        STATUS_WEBSITE_MONITOR_ID: "1",
        STATUS_API_MONITOR_ID: "2",
        STATUS_DOCS_MONITOR_ID: "3",
      },
      outboundService(request) {
        const url = new URL(request.url);
        contacted.push(url.origin);
        assert.equal(request.headers.get("Authorization"), "Bearer runtime-test");
        const id = Number(url.pathname.split("/").pop());
        if (id === 2 && redirectApiMonitor) return Response.redirect("https://redirect.invalid");
        return Response.json({ id, status: id === 2 ? "DOWN" : "UP" });
      },
    }),
  );

  try {
    const worker = await runtime.getWorker();
    const collect = () => worker.scheduled({ cron: "*/5 * * * *" });
    const url = new URL("/api/status", await runtime.ready);
    const read = async () => (await fetch(url)).json();
    assert.equal((await read()).updatedAt, null);

    assert.equal((await collect()).outcome, "ok");
    const first = await read();
    assert.equal(first.stale, false);
    assert.deepEqual(
      first.services.map(({ state }) => state),
      ["up", "down", "up"],
    );

    redirectApiMonitor = true;
    assert.equal((await collect()).outcome, "exception");
    assert.deepEqual(await read(), { ...first, stale: true });

    redirectApiMonitor = false;
    assert.equal((await collect()).outcome, "ok");
    assert.equal((await read()).stale, false);
    assert.deepEqual(contacted, Array(9).fill("https://api.uptimerobot.com"));
  } finally {
    await runtime.dispose();
  }
});

test("the Workers runtime serves a real-shaped public page and preserves it on failure", async () => {
  const build = await Bun.build({ entrypoints: ["src/worker.ts"], target: "browser" });
  assert.ok(build.success);
  const script = await build.outputs[0].text();
  let calls = 0;
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script,
      cf: false,
      compatibilityDate: "2026-11-01",
      kvNamespaces: ["SNAPSHOTS"],
      bindings: { UPTIMEROBOT_STATUS_PAGE_ID: "testPage" },
      outboundService(request) {
        assert.equal(request.headers.has("Authorization"), false);
        if (
          request.url ===
          "https://stats.uptimerobot.com/api/getMonitor/testPage?m=10&region=_default"
        ) {
          return Response.json({
            status: "ok",
            monitor: {
              monitorId: 10,
              checkInterval: "Checked every 5 minutes",
              logs: [{ label: "started", dateGMTISO: "2026-11-24T08:30:00+00:00" }],
            },
          });
        }
        assert.equal(request.url, "https://stats.uptimerobot.com/api/getMonitorList/testPage");
        calls++;
        if (calls === 2) return new Response(null, { status: 503 });
        const ratio = { ratio: "100.000", label: "excellent" };
        return Response.json({
          status: "ok",
          psp: { totalMonitors: 1 },
          data: [
            {
              monitorId: 10,
              name: "Kipivo Test",
              statusClass: "success",
              "30dRatio": ratio,
              "90dRatio": ratio,
              dailyRatios: [{ date: "2026-11-25", ...ratio }],
            },
          ],
        });
      },
    }),
  );
  try {
    const worker = await runtime.getWorker();
    const collect = () => worker.scheduled({ cron: "*/5 * * * *" });
    const url = new URL("/api/status", await runtime.ready);
    const read = async () => (await fetch(url)).json();
    assert.deepEqual(await read(), {
      updatedAt: null,
      stale: true,
      sourceUrl: "https://stats.uptimerobot.com/testPage",
      services: [],
    });

    assert.equal((await collect()).outcome, "ok");
    const first = await read();
    assert.equal(first.stale, false);
    assert.deepEqual(first.services, [
      {
        id: "10",
        state: "up",
        name: "Kipivo Test",
        detailUrl: "https://stats.uptimerobot.com/testPage/10",
        uptime: 100,
        uptime30d: 100,
        history: [{ date: "2026-11-25", uptime: 100 }],
        checkIntervalSeconds: 300,
        detailsUpdatedAt: first.updatedAt,
        events: [{ timestamp: "2026-11-24T08:30:00.000Z", type: "started" }],
      },
    ]);

    assert.equal((await collect()).outcome, "exception");
    assert.deepEqual(await read(), { ...first, stale: true });
    assert.equal(calls, 2);
  } finally {
    await runtime.dispose();
  }
});
