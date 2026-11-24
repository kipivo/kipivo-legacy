import type { Cache } from "@kipivo/cache/factory";
import { checkBoardRevision, type BoardRevisionWatcher } from "@kipivo/core/board";
import { log } from "@kipivo/logger";
import { createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

type BoardScope = "personal" | "team";
type Signals = Pick<Cache, "publishSignal" | "subscribeSignal">;

// Leave room for authentication and database reads inside the Web proxy's 10s deadline.
const holdMs = 6_000;
const reconnectMs = 250;
const maxWaiters = 512;

export function createBoardNotifications(
  cache: Signals | null,
  databaseUrl: string,
  authSecret: string,
) {
  const secret = createHmac("sha256", authSecret).update(databaseUrl).digest();
  const shutdown = new AbortController();
  let waiting = 0;
  let nextWarning = 0;

  function warnUnavailable(operation: "publish" | "subscribe") {
    const now = Date.now();
    if (shutdown.signal.aborted || now < nextWarning) return;
    nextWarning = now + 60_000;
    log.warn({ action: "board.notifications_unavailable", operation });
  }

  function channel(scope: BoardScope, id: string) {
    const digest = createHmac("sha256", secret).update(scope).update("\0").update(id).digest("hex");
    return `board:v1:${digest}`;
  }

  function watcher(scope: BoardScope): BoardRevisionWatcher {
    if (!cache) return checkBoardRevision;
    const signals = cache;
    return async (id, readRevision, revision, signal) => {
      const request = signal ? AbortSignal.any([shutdown.signal, signal]) : shutdown.signal;
      const check = () => checkBoardRevision(id, readRevision, revision, request);
      const before = await check();
      if (!("value" in before) || waiting >= maxWaiters) return before;
      if (before.value.changed)
        return { status: "ok", value: { changed: true, retryAfterMs: reconnectMs } };

      const notification = new AbortController();
      const stop = AbortSignal.any([request, notification.signal]);
      const deadline = performance.now() + holdMs;
      let unsubscribe: (() => void) | undefined;
      waiting++;
      try {
        try {
          unsubscribe = await signals.subscribeSignal(channel(scope, id), () =>
            notification.abort(),
          );
        } catch {
          warnUnavailable("subscribe");
          return await check();
        }

        // A commit can land between the first read and Redis acknowledging SUBSCRIBE.
        let latest = await check();
        if ("value" in latest && !latest.value.changed) {
          try {
            await delay(Math.max(0, deadline - performance.now()), undefined, { signal: stop });
          } catch {
            request.throwIfAborted();
          }
          // Recheck membership and revision even on timeout: Pub/Sub does not replay missed events.
          latest = await check();
        }
        return "value" in latest
          ? { status: "ok", value: { changed: latest.value.changed, retryAfterMs: reconnectMs } }
          : latest;
      } finally {
        waiting--;
        unsubscribe?.();
      }
    };
  }

  return {
    watcher,
    notify(scope: BoardScope, id: string) {
      // The write is already committed. A missed notification is recovered by the next DB check.
      if (cache && !shutdown.signal.aborted)
        void cache.publishSignal(channel(scope, id)).catch(() => warnUnavailable("publish"));
    },
    close: () => shutdown.abort(),
  };
}
