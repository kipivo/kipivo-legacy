import type { Fetcher, ServiceStatus } from "./provider";
import { isRecord, ratio, statusPageUrl } from "./public-page";

const day = 86_400_000;
const maxDetailMonitors = 4;
const detailFreshnessMs = 15 * 60_000;
const cronIntervalMs = 5 * 60_000;
const responseTimeDays = 2;

const regionNames = {
  na: "North America",
  eu: "Europe",
  as: "Asia",
  oc: "Oceania",
} as const;
type RegionId = keyof typeof regionNames;

interface Window {
  from: string;
  to: string;
}

interface ResponseTimeSeries extends Window {
  averageMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  points: { timestamp: string; ms: number }[];
}

export interface ResponseTime extends ResponseTimeSeries {
  regions?: (ResponseTimeSeries & { id: RegionId; name: string })[];
}

export interface Reliability extends Window {
  uptime: number;
  downtimeSeconds: number;
  incidentCount: number;
  meanTimeBetweenFailuresSeconds: number | null;
}

export interface ServiceEvent {
  timestamp: string;
  type: "started" | "up" | "down" | "paused";
}

type ReadStats = (
  monitor: string,
  report: "response-time" | "response-time/all" | "uptime",
  query: URLSearchParams,
) => Promise<unknown>;

async function optional<T>(collect: () => Promise<T>): Promise<T | undefined> {
  try {
    return await collect();
  } catch {
    return undefined;
  }
}

function isoDate(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) {
    throw new Error("Invalid detail timestamp");
  }
  return new Date(value).toISOString();
}

function reportWindow(from: unknown, to: unknown): Window {
  const window = { from: isoDate(from), to: isoDate(to) };
  if (window.from >= window.to) throw new Error("Invalid statistics window");
  return window;
}

function nonnegative(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error("Invalid monitor statistic");
  }
  return value;
}

function nullableNumber(value: unknown): number | null {
  return value === null ? null : nonnegative(value);
}

function responseTime(value: unknown): ResponseTimeSeries {
  if (!isRecord(value) || !isRecord(value.summary)) {
    throw new Error("Invalid response time report");
  }
  const window = reportWindow(value.from, value.to);
  const samples = new Map<string, number>();
  if (Array.isArray(value.time_series)) {
    for (const point of value.time_series) {
      if (!isRecord(point)) throw new Error("Invalid response time point");
      const timestamp = isoDate(point.timestamp);
      if (timestamp >= window.from && timestamp <= window.to) {
        samples.set(timestamp, nonnegative(point.value));
      }
    }
  }
  return {
    ...window,
    averageMs: nullableNumber(value.summary.avg),
    minMs: nullableNumber(value.summary.min),
    maxMs: nullableNumber(value.summary.max),
    points: [...samples]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([timestamp, ms]) => ({ timestamp, ms })),
  };
}

function reliability(value: unknown): Reliability {
  if (!isRecord(value)) throw new Error("Invalid reliability report");
  const uptime = nonnegative(value.uptime);
  const incidentCount = nonnegative(value.incident_count);
  if (uptime > 100 || !Number.isSafeInteger(incidentCount)) {
    throw new Error("Invalid reliability totals");
  }
  return {
    ...reportWindow(value.from, value.to),
    uptime,
    downtimeSeconds: nonnegative(value.total_downtime_seconds),
    incidentCount,
    meanTimeBetweenFailuresSeconds: nullableNumber(value.mtbf),
  };
}

function eventType(value: unknown): ServiceEvent["type"] | undefined {
  switch (value) {
    case "started":
    case "up":
    case "down":
    case "paused":
      return value;
    default:
      return undefined;
  }
}

function publicEvents(logs: unknown[]): ServiceEvent[] {
  const events: ServiceEvent[] = [];
  for (const log of logs.slice(0, 20)) {
    if (!isRecord(log)) continue;
    const type = eventType(log.label);
    if (!type) continue;
    try {
      events.push({ type, timestamp: isoDate(log.dateGMTISO) });
    } catch {
      // A display-only or malformed timestamp cannot be localized reliably.
    }
  }
  return events.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

function intervalSeconds(value: unknown): number | undefined {
  if (typeof value !== "string") return;
  const match = /^Checked every (\d+) (second|minute|hour)s?$/i.exec(value);
  if (!match) return;
  const unit = match[2]?.toLowerCase();
  const seconds = Number(match[1]) * (unit === "hour" ? 3_600 : unit === "minute" ? 60 : 1);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
}

async function publicDetail(
  pageId: string,
  monitorId: string,
  fetcher: Fetcher,
  region: RegionId | "_default" = "_default",
) {
  const url = new URL(`/api/getMonitor/${pageId}`, statusPageUrl(pageId));
  url.searchParams.set("m", monitorId);
  url.searchParams.set("region", region);
  const response = await fetcher(url.href, {
    method: "GET",
    headers: { Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Unsuccessful public detail request");
  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    value.status !== "ok" ||
    !isRecord(value.monitor) ||
    value.monitor.monitorId !== Number(monitorId)
  ) {
    throw new Error("Invalid public detail report");
  }
  return {
    detail: value.monitor,
    timezone: value.timezone,
    date: response.headers.get("Date"),
  };
}

function statsQuery(to: Date, days: number): URLSearchParams {
  return new URLSearchParams({
    from: new Date(to.getTime() - days * day).toISOString(),
    to: to.toISOString(),
  });
}

// The public chart reports its last two days in the page timezone.
function publicResponseTime(
  detail: Record<string, unknown>,
  timezone: unknown,
  date: string | null,
): ResponseTimeSeries | undefined {
  if (
    !Array.isArray(detail.responseTimes) ||
    !isRecord(detail.responseTimeStats) ||
    typeof timezone !== "string" ||
    !/^[+-]\d{2}:\d{2}$/.test(timezone) ||
    !date ||
    !Number.isFinite(Date.parse(date))
  )
    return;

  const end = new Date(date);
  const summary = detail.responseTimeStats;
  const empty = summary.total_requests === 0;
  const time_series = detail.responseTimes.map((point: unknown) => {
    if (!isRecord(point) || typeof point.datetime !== "string") {
      throw new Error("Invalid public response time point");
    }
    const local = /^([A-Za-z]+ \d{1,2}, \d{4}), (\d{1,2}:\d{2})(?::(\d{2}))?$/.exec(point.datetime);
    if (!local) throw new Error("Invalid public response time timestamp");
    const timestamp = new Date(`${local[1]} ${local[2]}:${local[3] ?? "00"} ${timezone}`);
    return { timestamp: timestamp.toISOString(), value: point.value };
  });
  return responseTime({
    from: new Date(end.getTime() - responseTimeDays * day).toISOString(),
    to: end.toISOString(),
    summary: {
      avg: empty ? null : summary.avg_response_time,
      min: empty ? null : summary.min_response_time,
      max: empty ? null : summary.max_response_time,
    },
    time_series,
  });
}

function publicRegions(value: unknown): RegionId[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.filter(
        (id): id is RegionId => typeof id === "string" && Object.hasOwn(regionNames, id),
      ),
    ),
  ];
}

async function loadResponseTime(
  pageId: string,
  serviceId: string,
  report: Awaited<ReturnType<typeof publicDetail>>,
  fetcher: Fetcher,
  now: Date,
  readStats?: ReadStats,
): Promise<ResponseTime | undefined> {
  const { detail, timezone, date } = report;
  if (!Array.isArray(detail.responseTimes) || !isRecord(detail.responseTimeStats)) return;

  const regions = publicRegions(detail.regions);
  const query = statsQuery(now, responseTimeDays);
  query.set("includeTimeSeries", "true");
  const stats = readStats
    ? await optional(() =>
        readStats(serviceId, regions.length ? "response-time/all" : "response-time", query),
      )
    : undefined;
  const groupedStats = regions.length > 0 && isRecord(stats) ? stats : undefined;
  const authenticated = stats
    ? await optional(async () => responseTime(regions.length ? groupedStats?.all : stats))
    : undefined;
  const aggregate =
    authenticated ?? (await optional(async () => publicResponseTime(detail, timezone, date)));
  if (!aggregate) return;

  const regionalSeries: NonNullable<ResponseTime["regions"]> = [];
  for (const id of regions) {
    const series = groupedStats
      ? await optional(async () => responseTime(groupedStats[id]))
      : undefined;
    const region =
      series ??
      (await optional(async () => {
        const report = await publicDetail(pageId, serviceId, fetcher, id);
        return publicResponseTime(report.detail, report.timezone, report.date);
      }));
    if (region) regionalSeries.push({ id, name: regionNames[id], ...region });
  }
  return regionalSeries.length ? { ...aggregate, regions: regionalSeries } : aggregate;
}

function retainRecentDetails(
  service: ServiceStatus,
  previous: ServiceStatus | undefined,
  now: Date,
) {
  if (!previous?.detailsUpdatedAt) return;
  const age = now.getTime() - Date.parse(previous.detailsUpdatedAt);
  if (!(age >= 0 && age < detailFreshnessMs)) return;
  service.detailsUpdatedAt = previous.detailsUpdatedAt;
  service.uptime24h = previous.uptime24h;
  service.uptime7d = previous.uptime7d;
  service.checkIntervalSeconds = previous.checkIntervalSeconds;
  service.events = previous.events;
  service.responseTime = previous.responseTime;
  service.reliability = previous.reliability;
}

export async function loadPublicDetails(
  services: ServiceStatus[],
  pageId: string,
  fetcher: Fetcher,
  now: Date,
  previousServices: ServiceStatus[],
  readStats?: ReadStats,
): Promise<void> {
  // Refresh four at a time to leave room under the v3 request limit for current states.
  const batchCount = Math.ceil(services.length / maxDetailMonitors);
  const batch = Math.floor(now.getTime() / cronIntervalMs) % batchCount;
  const start = batch * maxDetailMonitors;
  const previous = new Map(previousServices.map((service) => [service.id, service]));

  await Promise.all(
    services.map(async (service, index) => {
      if (index < start || index >= start + maxDetailMonitors) {
        retainRecentDetails(service, previous.get(service.id), now);
        return;
      }
      const report = await optional(() => publicDetail(pageId, service.id, fetcher));
      if (!report) return;

      const { detail } = report;
      service.detailsUpdatedAt = now.toISOString();
      const [uptime24h, uptime7d] = await Promise.all([
        optional(async () => ratio(detail["1dRatio"])),
        optional(async () => ratio(detail["7dRatio"])),
      ]);
      if (uptime24h !== undefined) service.uptime24h = uptime24h;
      if (uptime7d !== undefined) service.uptime7d = uptime7d;
      const seconds = intervalSeconds(detail.checkInterval);
      if (seconds !== undefined) service.checkIntervalSeconds = seconds;
      if (Array.isArray(detail.logs)) service.events = publicEvents(detail.logs);

      // A published monitor can still hide individual reports on the public page.
      const [latency, availability] = await Promise.all([
        loadResponseTime(pageId, service.id, report, fetcher, now, readStats),
        readStats && Array.isArray(detail.logs) && typeof service.uptime30d === "number"
          ? optional(async () =>
              reliability(await readStats(service.id, "uptime", statsQuery(now, 30))),
            )
          : undefined,
      ]);
      if (latency) service.responseTime = latency;
      if (availability) service.reliability = availability;
    }),
  );
}
