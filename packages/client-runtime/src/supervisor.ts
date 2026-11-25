type Failure = { status: "offline" | "error"; error?: unknown; retryImmediately?: boolean };
export type ConnectionState = { status: "idle" | "connecting" | "connected" } | Failure;

type Clock = {
  now(): number;
  random(): number;
  schedule(callback: () => void, delayMs: number): () => void;
};

const defaultClock: Clock = {
  now: Date.now,
  random: Math.random,
  schedule(callback, delayMs) {
    const timer = setTimeout(callback, delayMs);
    return () => clearTimeout(timer);
  },
};

type Options = {
  mode: "retry" | "once";
  run(attempt: { signal: AbortSignal; connected(): void }): Promise<Failure | void>;
  onState(state: ConnectionState): void;
  clock?: Clock;
};

export function createConnectionSupervisor({ mode, run, onState, clock = defaultClock }: Options) {
  let failures = 0;
  let active: AbortController | undefined;
  let cancelRetry: (() => void) | undefined;

  function start() {
    if (active) return;
    cancelRetry?.();
    cancelRetry = undefined;
    const attempt = (active = new AbortController());
    const { signal } = attempt;
    onState({ status: "connecting" });
    queueMicrotask(() => {
      if (!signal.aborted) void connect(attempt);
    });
  }

  async function connect(attempt: AbortController) {
    const { signal } = attempt;
    let connectedAt: number | undefined;
    let failure: Failure | void;
    try {
      failure = await run({
        signal,
        connected() {
          if (signal.aborted || connectedAt !== undefined) return;
          connectedAt = clock.now();
          onState({ status: "connected" });
        },
      });
    } catch (error) {
      failure = { status: "error", error };
    }
    if (signal.aborted) return;
    active = undefined;
    if (mode === "once" && connectedAt !== undefined && !failure) return;
    const disconnected = failure ?? { status: "offline" };
    if (mode === "retry") {
      if (connectedAt !== undefined && clock.now() - connectedAt >= 15_000) failures = 0;
      const delay = disconnected.retryImmediately
        ? 0
        : Math.min(8000, 500 * 2 ** Math.min(failures++, 4)) * (0.8 + 0.2 * clock.random());
      cancelRetry = clock.schedule(start, delay);
    }
    onState(
      disconnected.retryImmediately && mode === "retry" ? { status: "connecting" } : disconnected,
    );
  }

  return {
    start,
    wake() {
      if (!cancelRetry) return;
      start();
    },
    stop() {
      cancelRetry?.();
      cancelRetry = undefined;
      active?.abort();
      active = undefined;
      failures = 0;
    },
  };
}
