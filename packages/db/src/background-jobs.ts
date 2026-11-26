import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Database } from "./factory";
import { backgroundJob, scheduledJob } from "./schema";

const now = sql`now()`;
const pending = eq(backgroundJob.status, "pending");
const unclaimedJob = or(isNull(backgroundJob.leaseUntil), lte(backgroundJob.leaseUntil, now));
const clearedLease = { leaseToken: null, leaseUntil: null };

export interface EnqueueBackgroundJobInput {
  type: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  priority?: number;
  maxAttempts?: number;
  availableAt?: Date;
  expiresAt?: Date;
}

export interface ClaimedBackgroundJob {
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

export interface ClaimedSchedule {
  name: string;
  intervalMs: number;
  leaseToken: string;
}

export function createBackgroundJobRepository(db: Database) {
  return {
    async enqueue(input: EnqueueBackgroundJobInput): Promise<{ id: string; inserted: boolean }> {
      const id = randomUUID();
      const rows = await db
        .insert(backgroundJob)
        .values({
          id,
          type: input.type,
          payload: input.payload,
          ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.maxAttempts !== undefined ? { maxAttempts: input.maxAttempts } : {}),
          ...(input.availableAt ? { availableAt: input.availableAt } : {}),
          ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
        })
        .onConflictDoNothing({ target: backgroundJob.idempotencyKey })
        .returning({ id: backgroundJob.id });
      return rows[0] ? { id: rows[0].id, inserted: true } : { id, inserted: false };
    },

    claim({
      types,
      leaseMs,
      limit,
    }: {
      types?: readonly string[];
      leaseMs: number;
      limit: number;
    }): Promise<ClaimedBackgroundJob[]> {
      return db.transaction(async (tx) => {
        const next = await tx
          .select({ id: backgroundJob.id })
          .from(backgroundJob)
          .where(
            and(
              pending,
              unclaimedJob,
              lte(backgroundJob.availableAt, now),
              or(isNull(backgroundJob.expiresAt), gt(backgroundJob.expiresAt, now)),
              ...(types?.length ? [inArray(backgroundJob.type, [...types])] : []),
            ),
          )
          .orderBy(
            desc(backgroundJob.priority),
            asc(backgroundJob.availableAt),
            asc(backgroundJob.id),
          )
          .limit(limit)
          .for("update", { skipLocked: true });
        if (!next.length) return [];

        const leaseToken = randomUUID();
        const rows = await tx
          .update(backgroundJob)
          .set({
            leaseToken,
            leaseUntil: sql`now() + ${leaseMs} * interval '1 millisecond'`,
            attempts: sql`${backgroundJob.attempts} + 1`,
          })
          .where(
            inArray(
              backgroundJob.id,
              next.map(({ id }) => id),
            ),
          )
          .returning({
            id: backgroundJob.id,
            type: backgroundJob.type,
            payload: backgroundJob.payload,
            attempts: backgroundJob.attempts,
            maxAttempts: backgroundJob.maxAttempts,
          });
        return rows.map((row) => ({ ...row, leaseToken }));
      });
    },

    async settle(
      lease: { id: string; leaseToken: string },
      settlement: BackgroundJobSettlement,
    ): Promise<boolean> {
      const values =
        settlement.status === "retry"
          ? {
              ...clearedLease,
              availableAt: settlement.availableAt,
              lastError: settlement.error,
            }
          : settlement.status === "completed"
            ? {
                ...clearedLease,
                status: "completed" as const,
                lastError: null,
                finishedAt: now,
              }
            : {
                ...clearedLease,
                status: settlement.status,
                lastError: settlement.error,
                finishedAt: now,
              };

      const rows = await db
        .update(backgroundJob)
        .set(values)
        .where(
          and(
            pending,
            eq(backgroundJob.id, lease.id),
            eq(backgroundJob.leaseToken, lease.leaseToken),
          ),
        )
        .returning({ id: backgroundJob.id });
      return rows.length > 0;
    },

    async registerSchedule(name: string, intervalMs: number): Promise<void> {
      await db.insert(scheduledJob).values({ name, intervalMs }).onConflictDoUpdate({
        target: scheduledJob.name,
        set: { intervalMs },
      });
    },

    claimSchedule(name: string, leaseMs: number): Promise<ClaimedSchedule | null> {
      return db.transaction(async (tx) => {
        const [due] = await tx
          .select({ name: scheduledJob.name, intervalMs: scheduledJob.intervalMs })
          .from(scheduledJob)
          .where(
            and(
              eq(scheduledJob.name, name),
              lte(scheduledJob.nextRunAt, now),
              or(isNull(scheduledJob.leaseUntil), lte(scheduledJob.leaseUntil, now)),
            ),
          )
          .for("update", { skipLocked: true });
        if (!due) return null;

        const leaseToken = randomUUID();
        await tx
          .update(scheduledJob)
          .set({
            leaseToken,
            leaseUntil: sql`now() + ${leaseMs} * interval '1 millisecond'`,
          })
          .where(eq(scheduledJob.name, name));

        return { name: due.name, intervalMs: due.intervalMs, leaseToken };
      });
    },

    async completeSchedule(
      lease: { name: string; intervalMs: number; leaseToken: string },
      outcome: { status: "ok" } | { status: "error"; error: string },
    ): Promise<boolean> {
      const rows = await db
        .update(scheduledJob)
        .set({
          leaseToken: null,
          leaseUntil: null,
          lastRunAt: now,
          nextRunAt: sql`now() + ${lease.intervalMs} * interval '1 millisecond'`,
          lastStatus: outcome.status,
          lastError: outcome.status === "error" ? outcome.error : null,
        })
        .where(
          and(eq(scheduledJob.name, lease.name), eq(scheduledJob.leaseToken, lease.leaseToken)),
        )
        .returning({ name: scheduledJob.name });
      return rows.length > 0;
    },
  };
}
