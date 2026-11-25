import { resolve } from "node:path";
import { SERVICE_IDS, type Snapshot } from "../src/provider";

const publicDir = resolve(import.meta.dir, "../dist/public");
const interval = 5 * 60_000;
const day = 24 * 60 * 60_000;
const lastHistoricalCheck = Math.floor(Date.now() / interval) * interval - 4 * interval;
const scenarios = [
  { path: "/", en: "Operational", zh: "正常" },
  { path: "/outage/", en: "API outage", zh: "API 故障" },
  { path: "/stale/", en: "Delayed update", zh: "更新延迟" },
] as const;
type Scenario = (typeof scenarios)[number];

function bilingual(en: string, zh: string) {
  return `<span lang="en">${en}</span><span lang="zh-CN">${zh}</span>`;
}

function page(scenario: Scenario) {
  const links = scenarios.map(({ path, en, zh }) => {
    const current = path === scenario.path ? ' aria-current="page"' : "";
    return `<a href="${path}" data-scenario="${path}"${current}>${bilingual(en, zh)}</a>`;
  });
  const controls = `<nav class="frame demo" aria-labelledby="demo-label">
    <div class="demo-label">
      <strong id="demo-label">${bilingual("Mock data", "模拟数据")}</strong>
    </div>
    <div>${links.join(" ")}</div>
  </nav>`;
  return new HTMLRewriter()
    .on("html", {
      element(el) {
        el.setAttribute("data-overview-path", scenario.path);
      },
    })
    .on("head", {
      element(el) {
        el.append('<link rel="stylesheet" href="/demo.css">', { html: true });
      },
    })
    .on("#demo-slot", {
      element(el) {
        el.replace(controls, { html: true });
      },
    })
    .transform(
      new Response(Bun.file(resolve(publicDir, "index.html")), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    );
}

function meanUptime(history: NonNullable<Snapshot["services"][number]["history"]>) {
  const values = history.flatMap(({ uptime }) => (uptime === null ? [] : [uptime]));
  return values.reduce((sum, uptime) => sum + uptime, 0) / values.length;
}

function snapshot(scenario: Scenario) {
  const stale = scenario.path === "/stale/";
  const lastCheck = stale ? lastHistoricalCheck : Math.floor(Date.now() / interval) * interval;
  const services: Snapshot["services"] = SERVICE_IDS.map((id, serviceIndex) => {
    const down = id === "api" && scenario.path === "/outage/";
    const history = Array.from({ length: 90 }, (_, index) => {
      const daysAgo = 89 - index;
      const date = new Date(lastCheck - daysAgo * day).toISOString().slice(0, 10);
      let uptime: number | null = 100;
      if (id === "api") {
        if (daysAgo === 0 && down) uptime = 75;
        if (daysAgo === 12) uptime = 96;
        if (daysAgo === 42) uptime = 0;
      }
      if (id === "docs" && daysAgo === 58) uptime = null;
      return { date, uptime };
    });
    const iso = (timestamp: number) => new Date(timestamp).toISOString();
    const points = Array.from({ length: 192 }, (_, index) => {
      const timestamp = lastCheck - (191 - index) * 3 * interval;
      const baseline = 126 + serviceIndex * 43;
      const variation = Math.round(Math.sin(index * 0.31) * 27 + ((index * 71) % 47));
      const spike = id === "api" && index > 176 && index < 183 ? (index - 176) * 68 : 0;
      return { timestamp: iso(timestamp), ms: baseline + variation + spike };
    }).filter(({ timestamp }) => !down || Date.parse(timestamp) < lastCheck - 6 * 60 * 60_000);
    function summarize(samples: typeof points) {
      const values = samples.map(({ ms }) => ms);
      return {
        from: iso(lastCheck - 2 * day),
        to: iso(lastCheck),
        minMs: Math.min(...values),
        maxMs: Math.max(...values),
        averageMs: values.reduce((sum, value) => sum + value, 0) / values.length,
        points: samples,
      };
    }
    const downtimeSeconds = id === "api" ? 3_456 + (down ? 21_600 : 0) : 0;
    const incidentCount = id === "api" ? (down ? 2 : 1) : 0;
    return {
      id,
      state: down ? "down" : "up",
      history,
      uptime: meanUptime(history),
      uptime30d: 100 * (1 - (downtimeSeconds * 1_000) / (30 * day)),
      uptime24h: down ? 75 : 100,
      uptime7d: down ? 100 * (1 - 0.25 / 7) : 100,
      checkIntervalSeconds: interval / 1_000,
      detailsUpdatedAt: iso(lastCheck),
      ...(id !== "docs" && {
        responseTime: {
          ...summarize(points),
          regions: [
            {
              id: "na",
              name: "North America",
              ...summarize(points.map(({ timestamp, ms }) => ({ timestamp, ms: ms - 30 }))),
            },
            {
              id: "eu",
              name: "Europe",
              ...summarize(points.map(({ timestamp, ms }) => ({ timestamp, ms: ms + 30 }))),
            },
          ],
        },
      }),
      reliability: {
        from: iso(lastCheck - 30 * day),
        to: iso(lastCheck),
        uptime: 100 * (1 - (downtimeSeconds * 1_000) / (30 * day)),
        downtimeSeconds,
        incidentCount,
        meanTimeBetweenFailuresSeconds: incidentCount === 2 ? (12 * day) / 1_000 - 25_056 : null,
      },
      events: [
        ...(down ? [{ type: "down" as const, timestamp: iso(lastCheck - 6 * 60 * 60_000) }] : []),
        ...(id === "api"
          ? [
              { type: "up" as const, timestamp: iso(lastCheck - 12 * day + 3_456_000) },
              { type: "down" as const, timestamp: iso(lastCheck - 12 * day) },
            ]
          : []),
        { type: "started" as const, timestamp: iso(lastCheck - 89 * day) },
      ],
    };
  });
  return Response.json(
    {
      source: "mock",
      updatedAt: new Date(lastCheck).toISOString(),
      stale,
      services,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const routes: Record<string, () => Response> = {};
for (const file of new Bun.Glob("**/*").scanSync({ cwd: publicDir, onlyFiles: true })) {
  if (file !== "index.html" && file !== "_redirects")
    routes[`/${file}`] = () => new Response(Bun.file(resolve(publicDir, file)));
}
routes["/demo.css"] = () => new Response(Bun.file(resolve(import.meta.dir, "style.css")));
for (const scenario of scenarios) {
  routes[scenario.path] = () => page(scenario);
  routes[`${scenario.path}monitors/:id`] = () => page(scenario);
  routes[`${scenario.path}monitors/:id/`] = () => page(scenario);
  routes[`${scenario.path}api/status`] = () => snapshot(scenario);
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 8788,
  routes,
  fetch: () => new Response("Not found", { status: 404 }),
});
console.log(`Kipivo status demo: ${server.url}`);
