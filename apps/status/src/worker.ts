import {
  collectSnapshot,
  publicStatusPageId,
  SERVICE_IDS,
  type ProviderEnv,
  type Snapshot,
} from "./provider";
import { statusPageUrl } from "./public-page";

interface StatusEnv extends ProviderEnv {
  SNAPSHOTS: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string): Promise<void>;
  };
}

const maxAge = 15 * 60_000;

function storageKeys(env: ProviderEnv) {
  const pageId = publicStatusPageId(env);
  const mode = env.UPTIMEROBOT_API_KEY?.trim() ? ":v3" : "";
  const suffix = pageId ? `:uptimerobot-page:${pageId}${mode}` : "";
  return {
    latestKey: `public-status:v1${suffix}`,
    failedAtKey: `collection-failed-at:v1${suffix}`,
  };
}

function unavailable(status: number, sourceUrl?: string) {
  return Response.json(
    {
      updatedAt: null,
      stale: true,
      ...(sourceUrl && { sourceUrl }),
      services: sourceUrl ? [] : SERVICE_IDS.map((id) => ({ id, state: "unknown" })),
    },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export default {
  async fetch(request: Request, env: StatusEnv): Promise<Response> {
    if (new URL(request.url).pathname !== "/api/status") {
      return new Response(null, { status: 404 });
    }
    if (request.method !== "GET") {
      return new Response(null, { status: 405, headers: { Allow: "GET" } });
    }
    let sourceUrl: string | undefined;
    try {
      const pageId = publicStatusPageId(env);
      sourceUrl = pageId ? statusPageUrl(pageId) : undefined;
      const { latestKey, failedAtKey } = storageKeys(env);
      const [value, failedAt] = await Promise.all([
        env.SNAPSHOTS.get(latestKey),
        env.SNAPSHOTS.get(failedAtKey),
      ]);
      if (!value) return unavailable(failedAt ? 503 : 200, sourceUrl);
      const snapshot: Snapshot = JSON.parse(value);
      const updatedAt = Date.parse(snapshot.updatedAt);
      const age = Date.now() - updatedAt;
      const stale =
        !Number.isFinite(age) || age < 0 || age >= maxAge || Number(failedAt) > updatedAt;
      return Response.json(
        { ...snapshot, stale },
        { headers: { "Cache-Control": "public, max-age=30, must-revalidate" } },
      );
    } catch {
      return unavailable(503, sourceUrl);
    }
  },

  async scheduled(_event: unknown, env: StatusEnv): Promise<void> {
    const { latestKey, failedAtKey } = storageKeys(env);
    let previous: Snapshot | undefined;
    if (publicStatusPageId(env)) {
      try {
        const value = await env.SNAPSHOTS.get(latestKey);
        if (value) previous = JSON.parse(value);
      } catch {
        // Current status collection does not depend on previously cached detail.
      }
    }
    let snapshot: Snapshot;
    try {
      snapshot = await collectSnapshot(env, fetch, undefined, previous);
    } catch (error) {
      // A failed attempt must never overwrite a successful concurrent collection.
      await env.SNAPSHOTS.put(failedAtKey, String(Date.now()));
      throw error;
    }
    await env.SNAPSHOTS.put(latestKey, JSON.stringify(snapshot));
  },
};
