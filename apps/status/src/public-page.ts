import type { Fetcher, ServiceStatus } from "./provider";

const publicOrigin = "https://stats.uptimerobot.com";
const maxPages = 20;

export function statusPageUrl(pageId: string): string {
  if (!/^[a-z\d]+$/i.test(pageId)) {
    throw new Error("UPTIMEROBOT_STATUS_PAGE_ID must be a public status page identifier");
  }
  return `${publicOrigin}/${pageId}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function ratio(value: unknown): number | null {
  if (!isRecord(value) || typeof value.label !== "string") {
    throw new Error("Invalid uptime ratio");
  }
  if (value.label === "black") return null;
  if (typeof value.ratio !== "string" || !/^\d+(?:\.\d+)?$/.test(value.ratio)) {
    throw new Error("Invalid uptime ratio");
  }
  const percent = Number(value.ratio);
  if (percent > 100) throw new Error("Invalid uptime ratio");
  return percent;
}

function parseMonitor(monitor: unknown, sourceUrl: string): ServiceStatus {
  if (
    !isRecord(monitor) ||
    typeof monitor.monitorId !== "number" ||
    !Number.isSafeInteger(monitor.monitorId) ||
    monitor.monitorId < 1 ||
    typeof monitor.name !== "string" ||
    !monitor.name.trim() ||
    typeof monitor.statusClass !== "string" ||
    !Array.isArray(monitor.dailyRatios)
  ) {
    throw new Error("Invalid public monitor");
  }

  const id = String(monitor.monitorId);
  const state =
    monitor.statusClass === "success"
      ? "up"
      : monitor.statusClass === "danger"
        ? "down"
        : "unknown";

  return {
    id,
    name: monitor.name,
    state,
    detailUrl: `${sourceUrl}/${id}`,
    uptime: ratio(monitor["90dRatio"]),
    uptime30d: ratio(monitor["30dRatio"]),
    history: monitor.dailyRatios.map((day: unknown) => {
      if (!isRecord(day) || typeof day.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) {
        throw new Error("Invalid report date");
      }
      const timestamp = Date.parse(day.date);
      if (
        !Number.isFinite(timestamp) ||
        new Date(timestamp).toISOString().slice(0, 10) !== day.date
      ) {
        throw new Error("Invalid report date");
      }
      return { date: day.date, uptime: ratio(day) };
    }),
  };
}

export async function collectPublicServices(
  pageId: string,
  fetcher: Fetcher,
): Promise<ServiceStatus[]> {
  try {
    const sourceUrl = statusPageUrl(pageId);
    const endpoint = `${publicOrigin}/api/getMonitorList/${pageId}`;
    const signal = AbortSignal.timeout(45_000);
    const services = new Map<string, ServiceStatus>();
    let expectedTotal: number | undefined;

    for (let page = 1; page <= maxPages; page++) {
      const url = page === 1 ? endpoint : `${endpoint}?page=${page}`;
      const response = await fetcher(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "manual",
        signal,
      });
      if (!response.ok) throw new Error("Unsuccessful request");

      const payload: unknown = await response.json();
      if (
        !isRecord(payload) ||
        payload.status !== "ok" ||
        !Array.isArray(payload.data) ||
        !isRecord(payload.psp) ||
        typeof payload.psp.totalMonitors !== "number" ||
        !Number.isSafeInteger(payload.psp.totalMonitors) ||
        payload.psp.totalMonitors < 0
      ) {
        throw new Error("Invalid public status page data");
      }

      expectedTotal ??= payload.psp.totalMonitors;
      if (
        expectedTotal !== payload.psp.totalMonitors ||
        services.size + payload.data.length > expectedTotal ||
        (payload.data.length === 0 && expectedTotal > 0)
      ) {
        throw new Error("Inconsistent public status page data");
      }

      for (const monitor of payload.data) {
        const service = parseMonitor(monitor, sourceUrl);
        if (services.has(service.id)) throw new Error("Duplicate public monitor");
        services.set(service.id, service);
      }

      if (services.size === expectedTotal) return [...services.values()];
    }

    throw new Error("Public status page pagination limit exceeded");
  } catch {
    throw new Error("Could not read UptimeRobot public status page");
  }
}
