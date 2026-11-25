import type { EmailJobRepository } from "@kipivo/email/factory";
import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Database } from "./factory";
import { authEmailJob as job } from "./schema";

const now = sql`now()`;
const pending = eq(job.status, "pending");
const unclaimed = or(isNull(job.leaseUntil), lte(job.leaseUntil, now));
const clearedLease = { leaseToken: null, leaseUntil: null };
const done = { ...clearedLease, payload: null, finishedAt: now };
const cleanupLimit = 200;

export function createJobRepository(
  db: Database,
): EmailJobRepository & { oldestPendingEmailSeconds(): Promise<number> } {
  return {
    async enqueueEmail(email) {
      await db.insert(job).values(email);
    },

    claimEmail({ leaseMs, maxAttempts, limit }) {
      return db.transaction(async (tx) => {
        const next = await tx
          .select({ id: job.id })
          .from(job)
          .where(
            and(
              pending,
              unclaimed,
              lte(job.availableAt, now),
              gt(job.expiresAt, now),
              lt(job.attempts, maxAttempts),
            ),
          )
          .orderBy(asc(job.availableAt), asc(job.id))
          .limit(limit)
          .for("update", { skipLocked: true });
        if (!next.length) return [];
        const leaseToken = randomUUID();
        const results = await tx
          .update(job)
          .set({
            leaseToken,
            leaseUntil: sql`now() + ${leaseMs} * interval '1 millisecond'`,
            attempts: sql`${job.attempts} + 1`,
          })
          .where(
            inArray(
              job.id,
              next.map(({ id }) => id),
            ),
          )
          .returning({
            id: job.id,
            payload: sql<string>`${job.payload}`,
            expiresAt: job.expiresAt,
            attempts: job.attempts,
          });
        return results.map((email) => ({ ...email, leaseToken }));
      });
    },

    async settleEmail(lease, settlement) {
      const values =
        settlement.status === "retry"
          ? { ...clearedLease, availableAt: settlement.availableAt }
          : {
              ...done,
              status: settlement.status,
              failure: settlement.status === "failed" ? settlement.failure : null,
            };
      const rows = await db
        .update(job)
        .set(values)
        .where(and(pending, eq(job.id, lease.id), eq(job.leaseToken, lease.leaseToken)))
        .returning({ id: job.id });
      return rows.length > 0;
    },

    purgeEmail({ maxAttempts, retentionMs }) {
      return db.transaction(async (tx) => {
        const expired = tx
          .select({ id: job.id })
          .from(job)
          .where(
            and(pending, unclaimed, or(lte(job.expiresAt, now), gte(job.attempts, maxAttempts))),
          )
          .orderBy(asc(job.expiresAt), asc(job.id))
          .limit(cleanupLimit)
          .for("update", { skipLocked: true });
        const failures = await tx
          .update(job)
          .set({
            ...done,
            status: "failed",
            failure: sql`case when ${job.expiresAt} <= now() then 'expired' else 'attempts' end`,
          })
          .where(inArray(job.id, expired))
          .returning({ failure: sql<"expired" | "attempts">`${job.failure}` });

        const retained = tx
          .select({ id: job.id })
          .from(job)
          .where(lt(job.finishedAt, sql`now() - ${retentionMs} * interval '1 millisecond'`))
          .orderBy(asc(job.finishedAt), asc(job.id))
          .limit(cleanupLimit)
          .for("update", { skipLocked: true });
        await tx.delete(job).where(inArray(job.id, retained));
        return failures.map(({ failure }) => failure);
      });
    },

    async oldestPendingEmailSeconds() {
      const [row] = await db
        .select({
          age: sql<number>`coalesce(greatest(0, extract(epoch from statement_timestamp() - min(${job.createdAt}))), 0)`.mapWith(
            Number,
          ),
        })
        .from(job)
        .where(pending);
      return row?.age ?? 0;
    },
  };
}
