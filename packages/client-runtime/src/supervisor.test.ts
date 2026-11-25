import { expect, test } from "bun:test";
import { createConnectionSupervisor, type ConnectionState } from "./supervisor";

function fakeClock() {
  let time = 0;
  const tasks = new Map<() => void, number>();
  return {
    tasks,
    now: () => time,
    random: () => 0.5,
    schedule(callback: () => void, delay: number) {
      tasks.set(callback, delay);
      return () => {
        tasks.delete(callback);
      };
    },
    elapse(ms: number) {
      time += ms;
    },
    async retry() {
      const task = tasks.keys().next().value;
      task?.();
      await settle();
    },
  };
}

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
}

test("retries with capped jitter, resets after a stable stream, and can wake early", async () => {
  const clock = fakeClock();
  let stable = false;
  const states: string[] = [];
  const supervisor = createConnectionSupervisor({
    clock,
    mode: "retry",
    onState: ({ status }) => states.push(status),
    async run({ connected }) {
      if (stable) {
        connected();
        clock.elapse(15_000);
      }
      return { status: "offline" };
    },
  });
  supervisor.start();
  await settle();
  for (const delay of [450, 900, 1800, 3600, 7200, 7200]) {
    expect([...clock.tasks.values()]).toEqual([delay]);
    await clock.retry();
  }
  stable = true;
  supervisor.wake();
  await settle();
  expect(states.slice(-3)).toEqual(["connecting", "connected", "offline"]);
  expect([...clock.tasks.values()]).toEqual([450]);
  supervisor.stop();
  expect(clock.tasks.size).toBe(0);
});

test("manual mode runs once per start and ignores a stopped attempt's late result", async () => {
  const clock = fakeClock();
  const states: ConnectionState[] = [];
  const attempts: { signal: AbortSignal; complete: () => void }[] = [];
  const supervisor = createConnectionSupervisor({
    mode: "once",
    clock,
    onState: (state) => states.push(state),
    run({ signal, connected }) {
      return new Promise((resolve) => {
        attempts.push({
          signal,
          complete: () => {
            connected();
            resolve();
          },
        });
      });
    },
  });
  supervisor.start();
  supervisor.start();
  await settle();
  expect(attempts).toHaveLength(1);
  supervisor.stop();
  supervisor.start();
  await settle();
  expect(attempts).toHaveLength(2);
  expect(attempts[0].signal.aborted).toBe(true);
  attempts[0].complete();
  attempts[1].complete();
  await settle();
  expect(states.map(({ status }) => status)).toEqual(["connecting", "connecting", "connected"]);
  supervisor.wake();
  expect(clock.tasks.size).toBe(0);
});
