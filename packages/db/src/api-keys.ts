import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { personalApiKey, session, user } from "./schema";

const key = personalApiKey;
const publicFields = {
  id: key.id,
  name: key.name,
  suffix: key.suffix,
  createdAt: key.createdAt,
  expiresAt: key.expiresAt,
};
const identity = { id: key.id, ownerId: key.userId, expiresAt: key.expiresAt };
const active = gt(key.expiresAt, sql`statement_timestamp()`);
const sameVerification = eq(key.emailVerified, user.emailVerified);

export function createApiKeyRepository(db: Database) {
  return {
    list(ownerId: string) {
      return db
        .select({ ...publicFields, active: sql<boolean>`${active} AND ${sameVerification}` })
        .from(key)
        .innerJoin(user, eq(user.id, key.userId))
        .where(eq(key.userId, ownerId))
        .orderBy(desc(key.createdAt));
    },
    insert(sessionId: string, record: Omit<typeof key.$inferInsert, "emailVerified">) {
      return db.transaction(async (tx) => {
        const [owner] = await tx
          .select({ emailVerified: user.emailVerified })
          .from(user)
          .where(eq(user.id, record.userId))
          .for("share");
        if (!owner) return;
        const [activeSession] = await tx
          .select({ id: session.id })
          .from(session)
          .where(
            and(
              eq(session.id, sessionId),
              eq(session.userId, record.userId),
              gt(session.expiresAt, sql`statement_timestamp()`),
            ),
          )
          .for("share");
        if (!activeSession) return;
        const [saved] = await tx
          .insert(key)
          .values({ ...record, emailVerified: owner.emailVerified })
          .returning(publicFields);
        return saved && { ...saved, active: true };
      });
    },
    async revoke(ownerId: string, id: string) {
      const rows = await db
        .delete(key)
        .where(and(eq(key.userId, ownerId), eq(key.id, id)))
        .returning({ id: key.id });
      return rows.length !== 0;
    },
    async findActiveByDigest(digest: string) {
      const [record] = await db
        .select(identity)
        .from(key)
        .innerJoin(user, eq(user.id, key.userId))
        .where(and(eq(key.digest, digest), active, sameVerification));
      if (record) {
        await db
          .update(key)
          .set({ lastUsedAt: sql`now()` })
          .where(eq(key.id, record.id));
      }
      return record;
    },
    async isActive(ownerId: string, id: string) {
      const [record] = await db
        .select({ id: key.id })
        .from(key)
        .innerJoin(user, eq(user.id, key.userId))
        .where(and(eq(key.userId, ownerId), eq(key.id, id), active, sameVerification));
      return Boolean(record);
    },
  };
}
