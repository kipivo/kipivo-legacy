import { expect, it, vi } from "vitest";
import { createApp } from "../app";
import { createMetrics } from "../runtime/metrics";

it("exposes metrics only on the explicitly configured bearer-authenticated route", async () => {
  expect((await createApp().request("/metrics")).status).toBe(404);
  const token = "fixture-only-monitoring-token";
  const render = vi.fn(async () => "kipivo_fixture 1\n");
  const app = createApp({ metrics: { token, render } });

  const rejected: HeadersInit[] = [
    {},
    { Authorization: "Bearer incorrect" },
    { Authorization: `Basic ${token}` },
    { Cookie: `session=${token}` },
  ];
  for (const headers of rejected) {
    const denied = await app.request(`/metrics?token=${token}`, { headers });
    expect(denied.status).toBe(401);
    expect(denied.headers.get("WWW-Authenticate")).toBe('Bearer realm="metrics"');
    expect(await denied.text()).not.toContain(token);
  }
  expect(render).not.toHaveBeenCalled();

  const headers = { Authorization: `bearer ${token}`, "X-Request-Id": "ignored-for-scrapes" };
  const success = await app.request("/metrics", { headers });
  expect(success.status).toBe(200);
  expect(success.headers.get("Content-Type")).toBe("text/plain; version=0.0.4; charset=utf-8");
  expect(success.headers.get("Cache-Control")).toBe("no-store");
  expect(success.headers.has("X-Request-Id")).toBe(false);
  expect(await success.text()).toBe("kipivo_fixture 1\n");
  expect((await app.request("/metrics", { method: "POST", headers })).status).toBe(404);
  expect(render).toHaveBeenCalledOnce();
});

it("reports replica-local counters and distinguishable queue readings", async () => {
  const first = createMetrics();
  const second = createMetrics();
  const finish = first.startBoardWatch("team");
  first.recordBoardFallback("team", "redis_subscribe_failed");
  first.recordBoardConfirmation("team", 0.025);
  first.recordBoardConfirmation("team", 0.4);
  first.recordJobs("file_delete", "succeeded", 2);
  first.recordJobs("mail", "failed");
  first.recordJobs("mail", "poll_failed");
  first.registerQueue("file_delete", async () => 12.5);
  first.registerQueue("mail", async () => {
    throw new Error("private failure detail");
  });

  const active = await first.render();
  expect(active).toContain('kipivo_board_watch_requests{scope="team"} 1\n');
  expect(active).toContain(
    'kipivo_board_notifications_degraded_total{scope="team",reason="redis_subscribe_failed"} 1\n',
  );
  expect(active).toContain(
    'kipivo_board_notification_confirmation_seconds_bucket{scope="team",le="0.025"} 1\n',
  );
  expect(active).toContain(
    'kipivo_board_notification_confirmation_seconds_bucket{scope="team",le="+Inf"} 2\n',
  );
  expect(active).toContain(
    'kipivo_board_notification_confirmation_seconds_count{scope="team"} 2\n',
  );
  expect(active).toContain(
    'kipivo_background_job_results_total{worker="file_delete",outcome="succeeded"} 2\n',
  );
  expect(active).toContain(
    'kipivo_background_job_results_total{worker="mail",outcome="failed"} 1\n',
  );
  expect(active).toContain(
    'kipivo_background_job_results_total{worker="mail",outcome="poll_failed"} 1\n',
  );
  expect(active).toContain(
    'kipivo_background_job_results_total{worker="file_delete",outcome="poll_failed"} 0\n',
  );
  expect(active).toContain('kipivo_background_queue_oldest_seconds{worker="file_delete"} 12.5\n');
  expect(active).toContain('kipivo_background_queue_read_success{worker="mail"} 0\n');
  expect(active).not.toContain('kipivo_background_queue_oldest_seconds{worker="mail"}');
  expect(active).not.toContain("private failure detail");

  finish();
  finish();
  expect(await first.render()).toContain('kipivo_board_watch_requests{scope="team"} 0\n');
  const independent = await second.render();
  expect(independent).toContain(
    'kipivo_board_notification_confirmation_seconds_count{scope="team"} 0\n',
  );
  expect(independent).toContain(
    'kipivo_background_job_results_total{worker="file_delete",outcome="succeeded"} 0\n',
  );
  expect(independent).not.toContain('kipivo_background_queue_oldest_seconds{worker="file_delete"}');
});

it("bounds a slow queue read and shares it across concurrent scrapes", async () => {
  vi.useFakeTimers();
  try {
    const metrics = createMetrics();
    let finishRead: ((age: number) => void) | undefined;
    const read = vi
      .fn<() => Promise<number>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRead = resolve;
          }),
      )
      .mockResolvedValue(0);
    metrics.registerQueue("mail", read);
    const scrapes = Promise.all([metrics.render(), metrics.render()]);
    await vi.advanceTimersByTimeAsync(1_000);
    for (const text of await scrapes) {
      expect(text).toContain('kipivo_background_queue_read_success{worker="mail"} 0\n');
    }
    expect(await metrics.render()).toContain(
      'kipivo_background_queue_read_success{worker="mail"} 0\n',
    );
    expect(read).toHaveBeenCalledOnce();
    finishRead?.(10);
    await vi.advanceTimersByTimeAsync(0);
    const recovered = await metrics.render();
    expect(recovered).toContain('kipivo_background_queue_read_success{worker="mail"} 1\n');
    expect(recovered).toContain('kipivo_background_queue_oldest_seconds{worker="mail"} 0\n');
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
