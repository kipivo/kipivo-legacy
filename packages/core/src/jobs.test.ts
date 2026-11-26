import { describe, expect, it, vi } from "vitest";
import { computeBackoffMs, createJobDispatcher, type BackgroundJobStore } from "./jobs";

describe("generic background job dispatcher", () => {
  it("computes bounded exponential backoff", () => {
    expect(computeBackoffMs(1, 1000, 10_000)).toBe(1000);
    expect(computeBackoffMs(2, 1000, 10_000)).toBe(2000);
    expect(computeBackoffMs(3, 1000, 10_000)).toBe(4000);
    expect(computeBackoffMs(6, 1000, 10_000)).toBe(10_000);
  });

  it("completes, retries with backoff, and dead-letters exhausted jobs", async () => {
    const settle = vi.fn(async () => true);
    const claim = vi
      .fn<BackgroundJobStore["claim"]>()
      .mockResolvedValueOnce([
        {
          id: "j1",
          type: "webhook",
          payload: { ok: true },
          attempts: 1,
          maxAttempts: 3,
          leaseToken: "l1",
        },
        {
          id: "j2",
          type: "webhook",
          payload: { ok: false },
          attempts: 1,
          maxAttempts: 3,
          leaseToken: "l2",
        },
        {
          id: "j3",
          type: "webhook",
          payload: { ok: false },
          attempts: 3,
          maxAttempts: 3,
          leaseToken: "l3",
        },
      ])
      .mockResolvedValueOnce([]);

    const store: BackgroundJobStore = {
      claim,
      settle,
      claimSchedule: vi.fn(async () => null),
      completeSchedule: vi.fn(async () => true),
    };

    const dispatcher = createJobDispatcher(store, {
      baseBackoffMs: 2_000,
      now: () => 1_000_000,
    });
    dispatcher.register("webhook", async (payload) => {
      if (!payload.ok) throw new Error("upstream 502");
    });

    const summary = await dispatcher.drain(new AbortController().signal);
    expect(summary).toEqual({ completed: 1, retried: 1, dead: 1 });
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ id: "j1" }), {
      status: "completed",
    });
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ id: "j2" }), {
      status: "retry",
      availableAt: new Date(1_002_000),
      error: "upstream 502",
    });
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ id: "j3" }), {
      status: "dead",
      error: "upstream 502",
    });
  });

  it("runs distributed scheduled jobs once per claimed lease", async () => {
    const claimSchedule = vi
      .fn<BackgroundJobStore["claimSchedule"]>()
      .mockResolvedValueOnce({ name: "sweep", intervalMs: 60_000, leaseToken: "t1" })
      .mockResolvedValueOnce(null);
    const completeSchedule = vi.fn(async () => true);
    const store: BackgroundJobStore = {
      claim: vi.fn(async () => []),
      settle: vi.fn(async () => true),
      claimSchedule,
      completeSchedule,
    };

    const dispatcher = createJobDispatcher(store);
    const work = vi.fn(async () => {});
    const signal = new AbortController().signal;

    expect(await dispatcher.runScheduled("sweep", work, signal)).toBe("ok");
    expect(await dispatcher.runScheduled("sweep", work, signal)).toBe("skipped");
    expect(work).toHaveBeenCalledTimes(1);
    expect(completeSchedule).toHaveBeenCalledWith(
      { name: "sweep", intervalMs: 60_000, leaseToken: "t1" },
      { status: "ok" },
    );
  });
});
