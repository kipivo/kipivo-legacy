import { describe, expect, it, vi } from "vitest";
import { createBoardNotifications } from "./board-watch";
import { createMetrics, type ApiMetrics } from "./metrics";

const ok = (value: number) => ({ status: "ok", value }) as const;
const updated = { status: "ok", value: { changed: true, retryAfterMs: 250 } };
const unchanged = { status: "ok", value: { changed: false, retryAfterMs: 15_000 } };

function signals(metrics?: ApiMetrics) {
  const stop = vi.fn();
  const publishSignal = vi.fn(async (_channel: string) => {});
  const subscribeSignal = vi.fn(async (_channel: string, _wake: () => void) => stop);
  const notifications = createBoardNotifications(
    { publishSignal, subscribeSignal },
    "install-a",
    "secret",
    metrics,
  );
  return { notifications, publishSignal, subscribeSignal, stop };
}

describe("cloud board notifications", () => {
  it("checks ownership and revision before registering waiters", async () => {
    const { notifications, subscribeSignal } = signals();
    const watch = notifications.watcher("team");
    expect(await watch("board", async () => ({ status: "not_found" }), 0)).toEqual({
      status: "not_found",
    });
    expect(await watch("board", async () => ok(4), 3)).toEqual(updated);
    expect(subscribeSignal).not.toHaveBeenCalled();
  });

  it("catches commits between the first revision check and subscription acknowledgement", async () => {
    const { notifications, stop } = signals();
    const read = vi.fn().mockResolvedValueOnce(ok(1)).mockResolvedValueOnce(ok(2));
    expect(await notifications.watcher("personal")("board", read, 1)).toEqual(updated);
    expect(stop).toHaveBeenCalledOnce();
  });

  it("rechecks access on notification and never publishes a board ID or task payload", async () => {
    const metrics = createMetrics();
    const { notifications, subscribeSignal, publishSignal, stop } = signals(metrics);
    const read = vi.fn().mockResolvedValue(ok(1));
    const result = notifications.watcher("team")("private-id", read, 1);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    notifications.notify("team", "private-id");
    const [channel, wake] = subscribeSignal.mock.calls[0]!;
    expect(publishSignal).toHaveBeenCalledWith(channel);
    expect(channel).toMatch(/^board:v1:[a-f0-9]{64}$/);
    read.mockResolvedValue({ status: "not_found" });
    wake();
    expect(await result).toEqual({ status: "not_found" });
    expect(await metrics.render()).toContain(
      'kipivo_board_notification_confirmation_seconds_count{scope="team"} 0\n',
    );
    expect(stop).toHaveBeenCalledOnce();
    notifications.notify("personal", "private-id");
    const other = createBoardNotifications(
      { publishSignal, subscribeSignal },
      "install-b",
      "secret",
    );
    other.notify("team", "private-id");
    expect(new Set(publishSignal.mock.calls.map(([topic]) => topic)).size).toBe(3);
  });

  it("measures in-flight watches and confirmation after a Redis signal", async () => {
    const metrics = createMetrics();
    const { notifications, subscribeSignal } = signals(metrics);
    const read = vi.fn().mockResolvedValue(ok(1));
    const result = notifications.watcher("team")("board", read, 1);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(await metrics.render()).toContain('kipivo_board_watch_requests{scope="team"} 1\n');
    read.mockResolvedValue(ok(2));
    subscribeSignal.mock.calls[0]![1]();
    expect(await result).toEqual(updated);
    const scraped = await metrics.render();
    expect(scraped).toContain('kipivo_board_watch_requests{scope="team"} 0\n');
    expect(scraped).toContain(
      'kipivo_board_notification_confirmation_seconds_count{scope="team"} 1\n',
    );
  });

  it(
    "recovers a missed signal by comparing the committed revision at the deadline",
    { timeout: 10_000 },
    async () => {
      const { notifications, stop } = signals();
      const read = vi.fn().mockResolvedValue(ok(1));
      const result = notifications.watcher("team")("board", read, 1);
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      read.mockResolvedValue(ok(2));
      expect(await result).toEqual(updated);
      expect(stop).toHaveBeenCalledOnce();
    },
  );

  it("unsubscribes when a browser leaves or the API shuts down", async () => {
    const metrics = createMetrics();
    const { notifications, stop } = signals(metrics);
    const read = vi.fn().mockResolvedValue(ok(0));
    const controller = new AbortController();
    const watch = notifications.watcher("personal");
    const first = watch("one", read, 0, controller.signal);
    const second = watch("two", read, 0);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(4));
    controller.abort();
    notifications.close();
    for (const response of await Promise.allSettled([first, second])) {
      expect(response).toMatchObject({ status: "rejected", reason: { name: "AbortError" } });
    }
    expect(stop).toHaveBeenCalledTimes(2);
    expect(await metrics.render()).toContain('kipivo_board_watch_requests{scope="personal"} 0\n');
  });

  it("continues checking committed revisions without Redis or after a subscription failure", async () => {
    const metrics = createMetrics();
    const { notifications, subscribeSignal, publishSignal } = signals(metrics);
    subscribeSignal.mockRejectedValue(new Error("offline"));
    publishSignal.mockRejectedValue(new Error("offline"));
    const read = async () => ok(0);
    expect(await notifications.watcher("team")("board", read, 0)).toEqual(unchanged);
    const local = createBoardNotifications(null, "install-a", "secret", metrics);
    expect(await local.watcher("personal")("board", read, 0)).toEqual(unchanged);
    notifications.notify("team", "board");
    const scraped = await metrics.render();
    expect(scraped).toContain(
      'kipivo_board_notifications_degraded_total{scope="personal",reason="redis_unconfigured"} 1\n',
    );
    expect(scraped).toContain(
      'kipivo_board_notifications_degraded_total{scope="team",reason="redis_subscribe_failed"} 1\n',
    );
    expect(scraped).toContain(
      'kipivo_board_notifications_degraded_total{scope="team",reason="redis_publish_failed"} 1\n',
    );
  });
});
