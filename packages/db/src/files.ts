import { fileStorageKey } from "@kipivo/account/files";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { pendingFileDeletion, personalFile, personalFileUpload, user } from "./schema";

const { id, name, size, createdAt, userId } = personalFile;
const fields = { id, name, size, createdAt };
const upload = personalFileUpload;
const uploadExpiresAt = sql`statement_timestamp() + interval '5 minutes'`;

async function lockOwner(db: Pick<Database, "select">, owner: string) {
  const [record] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, owner))
    .for("update");
  return record !== undefined;
}

async function readUsage(db: Pick<Database, "select">, owner: string) {
  const [usage] = await db
    .select({
      usedBytes:
        sql<number>`coalesce((select sum(${size}) from ${personalFile} where ${userId} = ${owner}), 0)`.mapWith(
          Number,
        ),
      reservedBytes:
        sql<number>`coalesce((select sum(${upload.size}) from ${upload} where ${upload.userId} = ${owner} and ${upload.expiresAt} > statement_timestamp()), 0)`.mapWith(
          Number,
        ),
    })
    .from(user)
    .where(eq(user.id, owner));
  return usage ?? { usedBytes: 0, reservedBytes: 0 };
}

export function createFileRepository(db: Database) {
  const owns = (owner: string, file: string) => and(eq(userId, owner), eq(id, file));
  return {
    reserveUpload(owner: string, file: string, bytes: number, limitBytes: number) {
      return db.transaction(async (tx) => {
        if (!(await lockOwner(tx, owner))) return "unavailable" as const;
        const { usedBytes, reservedBytes } = await readUsage(tx, owner);
        if (bytes > limitBytes - usedBytes - reservedBytes) return "quota" as const;

        await tx.insert(upload).values({
          id: file,
          userId: owner,
          size: bytes,
          expiresAt: uploadExpiresAt,
        });
        return "reserved" as const;
      });
    },
    completeUpload(file: typeof personalFile.$inferInsert) {
      return db.transaction(async (tx) => {
        if (!(await lockOwner(tx, file.userId))) return false;
        // Removing the active reservation here prevents it from being claimed as an orphan.
        const released = await tx
          .delete(upload)
          .where(
            and(
              eq(upload.id, file.id),
              eq(upload.userId, file.userId),
              eq(upload.size, file.size),
              sql`${upload.expiresAt} > clock_timestamp()`,
            ),
          )
          .returning({ id: upload.id });
        if (!released.length) return false;
        await tx.insert(personalFile).values(file);
        return true;
      });
    },
    releaseUpload(owner: string, file: string) {
      return db.transaction(async (tx) => {
        const key = eq(upload.id, file);
        const [reservation] = await tx
          .select({ owner: upload.userId })
          .from(upload)
          .where(key)
          .for("update");
        if (reservation) {
          if (reservation.owner === owner) await tx.update(upload).set({ userId: null }).where(key);
          return;
        }

        // A commit can succeed even when its response is lost. Do not queue a saved file.
        const [saved] = await tx.select({ id }).from(personalFile).where(eq(id, file));
        if (saved) return;
        // A late PUT can finish after an expired lease was swept. Invalidate any earlier cleanup claim.
        await tx
          .insert(pendingFileDeletion)
          .values({ storageKey: fileStorageKey(file), availableAt: uploadExpiresAt })
          .onConflictDoUpdate({
            target: pendingFileDeletion.storageKey,
            set: { availableAt: uploadExpiresAt, leaseToken: null, attempts: 0 },
          });
      });
    },
    queueExpiredUploads(limit: number) {
      return db.transaction(async (tx) => {
        const rows = await tx
          .select({ id: upload.id })
          .from(upload)
          .where(lte(upload.expiresAt, sql`statement_timestamp()`))
          .orderBy(asc(upload.expiresAt), asc(upload.id))
          .limit(limit)
          .for("update", { skipLocked: true });
        if (!rows.length) return 0;
        await tx
          .insert(pendingFileDeletion)
          .values(rows.map((row) => ({ storageKey: fileStorageKey(row.id) })))
          .onConflictDoNothing();
        await tx.delete(upload).where(
          inArray(
            upload.id,
            rows.map((row) => row.id),
          ),
        );
        return rows.length;
      });
    },
    list(owner: string, limit: number) {
      return db.transaction(
        async (tx) => {
          const [files, usage] = await Promise.all([
            tx
              .select(fields)
              .from(personalFile)
              .where(eq(userId, owner))
              .orderBy(desc(createdAt), desc(id))
              .limit(limit),
            readUsage(tx, owner),
          ]);
          return { files, usage };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async find(owner: string, file: string) {
      const [record] = await db.select(fields).from(personalFile).where(owns(owner, file));
      return record;
    },
    remove(owner: string, file: string) {
      return db.transaction(async (tx) => {
        const removed = await tx.delete(personalFile).where(owns(owner, file)).returning({ id });
        if (!removed.length) return false;
        await tx
          .insert(pendingFileDeletion)
          .values({ storageKey: fileStorageKey(file) })
          .onConflictDoNothing();
        return true;
      });
    },
    claimPendingDeletions(limit: number, token: string) {
      const queue = pendingFileDeletion;
      return db.transaction(async (tx) => {
        const rows = await tx
          .select({ key: queue.storageKey })
          .from(queue)
          .where(lte(queue.availableAt, sql`statement_timestamp()`))
          .orderBy(asc(queue.availableAt), asc(queue.storageKey))
          .limit(limit)
          .for("update", { skipLocked: true });
        if (!rows.length) return [];
        // Each claimed object starts immediately. Three bounded 30s S3 attempts fit the lease.
        return tx
          .update(queue)
          .set({
            leaseToken: token,
            attempts: sql`${queue.attempts} + 1`,
            availableAt: sql`statement_timestamp() + interval '2 minutes'`,
          })
          .where(
            inArray(
              queue.storageKey,
              rows.map(({ key }) => key),
            ),
          )
          .returning({ key: queue.storageKey });
      });
    },
    async completePendingDeletion(key: string, token: string) {
      const queue = pendingFileDeletion;
      const result = await db
        .delete(queue)
        .where(and(eq(queue.storageKey, key), eq(queue.leaseToken, token)))
        .returning({ key: queue.storageKey });
      return result.length > 0;
    },
    async retryPendingDeletion(key: string, token: string) {
      const queue = pendingFileDeletion;
      const result = await db
        .update(queue)
        .set({
          leaseToken: null,
          availableAt: sql`statement_timestamp() + interval '15 seconds' * power(2, least(${queue.attempts} - 1, 8))`,
        })
        .where(and(eq(queue.storageKey, key), eq(queue.leaseToken, token)))
        .returning({ key: queue.storageKey });
      return result.length > 0;
    },
    async oldestPendingDeletionSeconds() {
      const queue = pendingFileDeletion;
      const [row] = await db
        .select({
          age: sql<number>`coalesce(greatest(0, extract(epoch from statement_timestamp() - min(${queue.createdAt}))), 0)`.mapWith(
            Number,
          ),
        })
        .from(queue);
      return row?.age ?? 0;
    },
  };
}
