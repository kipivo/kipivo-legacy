import type { Cache } from "@kipivo/cache/factory";
import { startJobWorker } from "@kipivo/shared/job-worker";
import { log } from "@kipivo/logger";
import { createHmac } from "node:crypto";

type JobKind = "email" | "file_delete";
type Signals = Pick<Cache, "publishSignal" | "subscribeSignal">;

export function startCloudWorker(
  kind: JobKind,
  run: (signal: AbortSignal) => Promise<void>,
  { cache, databaseUrl, secret }: { cache: Signals | null; databaseUrl: string; secret: string },
  onPollFailed?: () => void,
) {
  const namespace = createHmac("sha256", secret).update(databaseUrl).digest("hex");
  const channel = `jobs:v1:${namespace}:${kind}`;
  let stopListening: (() => void) | undefined;
  let subscribing: Promise<void> | undefined;
  let closed = false;
  let nextWarning = 0;

  function warnSignal() {
    if (closed || Date.now() < nextWarning) return;
    nextWarning = Date.now() + 60_000;
    log.warn({ action: "jobs.signal_unavailable", kind });
  }

  function listen() {
    if (!cache || closed || stopListening || subscribing) return;
    subscribing = cache
      .subscribeSignal(channel, () => worker.wake())
      .then((stop) => {
        if (closed) stop();
        else stopListening = stop;
      })
      .catch(warnSignal)
      .finally(() => {
        subscribing = undefined;
      });
  }

  // Polling also recovers jobs whose producer stopped between the commit and the wake-up.
  const worker = startJobWorker(
    async (signal) => {
      listen();
      await run(signal);
    },
    {
      intervalMs: kind === "email" ? 5_000 : 15_000,
      onError: () => {
        onPollFailed?.();
        log.warn({ action: "jobs.poll_failed", kind });
      },
    },
  );

  return {
    notify() {
      if (closed) return;
      worker.wake();
      if (cache) void cache.publishSignal(channel).catch(warnSignal);
    },
    async close() {
      closed = true;
      stopListening?.();
      await worker.close();
      await subscribing;
    },
  };
}
