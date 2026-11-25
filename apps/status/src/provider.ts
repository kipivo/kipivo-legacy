import {
  loadPublicDetails,
  type Reliability,
  type ResponseTime,
  type ServiceEvent,
} from "./detail";
import { collectPublicServices, statusPageUrl } from "./public-page";

export const SERVICE_IDS = ["website", "api", "docs"] as const;

const monitorBindings = {
  website: "STATUS_WEBSITE_MONITOR_ID",
  api: "STATUS_API_MONITOR_ID",
  docs: "STATUS_DOCS_MONITOR_ID",
} as const;

export interface ProviderEnv {
  STATUS_WEBSITE_MONITOR_ID?: string;
  STATUS_API_MONITOR_ID?: string;
  STATUS_DOCS_MONITOR_ID?: string;
  UPTIMEROBOT_API_KEY?: string;
  UPTIMEROBOT_STATUS_PAGE_ID?: string;
}

type ServiceState = "up" | "down" | "paused" | "pending" | "unknown";

export interface ServiceStatus {
  id: string;
  state: ServiceState;
  name?: string;
  detailUrl?: string;
  uptime?: number | null;
  uptime30d?: number | null;
  detailsUpdatedAt?: string;
  uptime24h?: number | null;
  uptime7d?: number | null;
  checkIntervalSeconds?: number;
  events?: ServiceEvent[];
  responseTime?: ResponseTime;
  reliability?: Reliability;
  history?: { date: string; uptime: number | null }[];
}

export interface Snapshot {
  updatedAt: string;
  sourceUrl?: string;
  services: ServiceStatus[];
}

export type Fetcher = (url: string, options: RequestInit) => Promise<Response>;

function parseState(status: unknown): ServiceState {
  switch (status) {
    case "UP":
      return "up";
    case "DOWN":
      return "down";
    case "PAUSED":
      return "paused";
    case "STARTED":
    case "LOOKS_DOWN":
      return "pending";
    default:
      throw new Error("Unexpected monitor status");
  }
}

export function publicStatusPageId(env: ProviderEnv): string | undefined {
  if (SERVICE_IDS.some((id) => env[monitorBindings[id]]?.trim())) {
    return undefined;
  }
  return env.UPTIMEROBOT_STATUS_PAGE_ID?.trim() || undefined;
}

export async function collectSnapshot(
  env: ProviderEnv,
  fetcher: Fetcher = fetch,
  now?: Date,
  previous?: Snapshot,
): Promise<Snapshot> {
  const pageId = publicStatusPageId(env);
  const sourceUrl = pageId ? statusPageUrl(pageId) : undefined;
  const services = pageId
    ? await collectPublicServices(pageId, fetcher)
    : await collectPrivateServices(env, fetcher);
  const key = env.UPTIMEROBOT_API_KEY?.trim();
  if (pageId && key && services.length) {
    await loadAuthenticatedStates(services, key, fetcher);
  }

  const checkedAt = now ?? new Date();
  if (pageId && services.length) {
    await loadPublicDetails(
      services,
      pageId,
      fetcher,
      checkedAt,
      previous?.sourceUrl === sourceUrl && Array.isArray(previous?.services)
        ? previous.services
        : [],
      key
        ? (id, report, query) =>
            readV3(`${monitorsEndpoint}/${id}/stats/${report}?${query}`, key, fetcher)
        : undefined,
    );
  }

  return {
    updatedAt: checkedAt.toISOString(),
    ...(sourceUrl && { sourceUrl }),
    services,
  };
}

const monitorsEndpoint = "https://api.uptimerobot.com/v3/monitors";

async function readV3(url: string, apiKey: string, fetcher: Fetcher): Promise<unknown> {
  const response = await fetcher(url, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Unsuccessful request");
  return response.json();
}

async function loadAuthenticatedStates(
  published: ServiceStatus[],
  apiKey: string,
  fetcher: Fetcher,
): Promise<void> {
  const pending = new Map(published.map((service) => [Number(service.id), service]));
  const url = new URL(monitorsEndpoint);
  url.searchParams.set("limit", "200");
  const cursors = new Set<string>();
  try {
    while (pending.size) {
      const page = await readV3(url.href, apiKey, fetcher);
      if (!page || typeof page !== "object" || !("data" in page) || !Array.isArray(page.data)) {
        throw new Error("Invalid monitor list");
      }
      for (const monitor of page.data) {
        const service = pending.get(monitor?.id);
        if (service) {
          service.state = parseState(monitor.status);
          pending.delete(monitor.id);
        }
      }
      if (!pending.size) break;
      if (!("nextLink" in page) || typeof page.nextLink !== "string" || !page.data.length) {
        throw new Error("Missing published monitors");
      }
      // Only copy the cursor. The authenticated request always targets the fixed API endpoint.
      const cursor = new URL(page.nextLink, url).searchParams.get("cursor");
      if (!cursor || !/^\d+$/.test(cursor) || cursors.has(cursor) || cursors.size >= 19) {
        throw new Error("Invalid monitor pagination");
      }
      cursors.add(cursor);
      url.searchParams.set("cursor", cursor);
    }
  } catch {
    throw new Error("Could not read published monitor states from UptimeRobot v3");
  }
}

async function collectPrivateServices(
  env: ProviderEnv,
  fetcher: Fetcher,
): Promise<ServiceStatus[]> {
  const apiKey = env.UPTIMEROBOT_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("UPTIMEROBOT_API_KEY is required");
  }

  const monitors = SERVICE_IDS.map((id) => {
    const binding = monitorBindings[id];
    const configuredId = env[binding]?.trim();
    const monitorId = Number(configuredId);
    if (
      !configuredId ||
      !/^\d+$/.test(configuredId) ||
      !Number.isSafeInteger(monitorId) ||
      monitorId < 1
    ) {
      throw new Error(`${binding} must be a numeric UptimeRobot monitor ID`);
    }
    return { id, monitorId };
  });
  if (new Set(monitors.map(({ monitorId }) => monitorId)).size !== monitors.length) {
    throw new Error("Configure a distinct monitor ID for each service");
  }

  return Promise.all(
    monitors.map(async ({ id, monitorId }) => {
      try {
        const monitor = await readV3(`${monitorsEndpoint}/${monitorId}`, apiKey, fetcher);
        if (
          !monitor ||
          typeof monitor !== "object" ||
          !("id" in monitor) ||
          monitor.id !== monitorId ||
          !("status" in monitor)
        ) {
          throw new Error("Unexpected monitor response");
        }

        return { id, state: parseState(monitor.status) };
      } catch {
        throw new Error(`Could not read UptimeRobot status for ${id}`);
      }
    }),
  );
}
