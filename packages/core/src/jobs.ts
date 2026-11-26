export interface BackgroundJobRecord {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
  leaseToken: string;
}

export type BackgroundJobSettlement =
  | { status: "completed" }
  | { status: "retry"; availableAt: Date; error: string }
  | { status: "failed" | "dead"; error: string };

export interface ScheduledJobLease {
  name: string;
  intervalMs: number;
  leaseToken: string;
}

export interface BackgroundJobStore {
  claim(options: {
    types?: readonly string[];
    leaseMs: number;
    limit: number;
  }): Promise<BackgroundJobRecord[]>;
  settle(
    lease: { id: string; leaseToken: string },
    settlement: BackgroundJobSettlement,
  ): Promise<boolean>;
  claimSchedule(name: string, leaseMs: number): Promise<ScheduledJobLease | null>;
  completeSchedule(
    lease: ScheduledJobLease,
    outcome: { status: "ok" } | { status: "error"; error: string },
  ): Promise<boolean>;
}

export type BackgroundJobHandler = (
  payload: Record<string, unknown>,
  context: { jobId: string; attempt: number; signal: AbortSignal },
) => Promise<void>;

export function computeBackoffMs(attempt: number, baseMs = 5_000, maxMs = 15 * 60_000) {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

export function createJobDispatcher(
  store: BackgroundJobStore,
  options: {
    leaseMs?: number;
    batchSize?: number;
    maxBatches?: number;
    baseBackoffMs?: number;
    maxBackoffMs?: number;
    now?: () => number;
  } = {},
) {
  const leaseMs = options.leaseMs ?? 60_000;
  const batchSize = options.batchSize ?? 5;
  const maxBatches = options.maxBatches ?? 4;
  const baseBackoffMs = options.baseBackoffMs ?? 5_000;
  const maxBackoffMs = options.maxBackoffMs ?? 15 * 60_000;
  const now = options.now ?? (() => Date.now());
  const handlers = new Map<string, BackgroundJobHandler>();

  return {
    register(type: string, handler: BackgroundJobHandler) {
      handlers.set(type, handler);
    },

    async drain(
      signal: AbortSignal,
    ): Promise<{ completed: number; retried: number; dead: number }> {
      const types = Array.from(handlers.keys());
      let completed = 0;
      let retried = 0;
      let dead = 0;
      if (!types.length) return { completed, retried, dead };

      for (let i = 0; i < maxBatches && !signal.aborted; i++) {
        const batch = await store.claim({ types, leaseMs, limit: batchSize });
        if (!batch.length) break;

        await Promise.all(
          batch.map(async (job) => {
            const handler = handlers.get(job.type);
            if (!handler) {
              await store.settle(job, { status: "dead", error: `No handler for "${job.type}".` });
              dead += 1;
              return;
            }
            try {
              await handler(job.payload, { jobId: job.id, attempt: job.attempts, signal });
              await store.settle(job, { status: "completed" });
              completed += 1;
            } catch (cause) {
              const message = cause instanceof Error ? cause.message : String(cause);
              if (job.attempts >= job.maxAttempts) {
                await store.settle(job, { status: "dead", error: message });
                dead += 1;
              } else {
                const delay = computeBackoffMs(job.attempts, baseBackoffMs, maxBackoffMs);
                await store.settle(job, {
                  status: "retry",
                  availableAt: new Date(now() + delay),
                  error: message,
                });
                retried += 1;
              }
            }
          }),
        );

        if (batch.length < batchSize) break;
      }

      return { completed, retried, dead };
    },

    async runScheduled(
      name: string,
      task: (signal: AbortSignal) => Promise<void>,
      signal: AbortSignal,
    ): Promise<"skipped" | "ok" | "error"> {
      if (signal.aborted) return "skipped";
      const lease = await store.claimSchedule(name, leaseMs);
      if (!lease) return "skipped";
      try {
        await task(signal);
        await store.completeSchedule(lease, { status: "ok" });
        return "ok";
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        await store.completeSchedule(lease, { status: "error", error });
        return "error";
      }
    },
  };
}
