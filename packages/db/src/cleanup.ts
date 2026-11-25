import { lt, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { deviceCode, oauthClientAssertion, verification } from "./schema";

export function createCleanupRepository(db: Database) {
  return {
    purgeExpiredAuthRecords() {
      return db.transaction(async (tx) => {
        // Use a transaction-scoped lock, independent from the migration lock.
        const [lock] = await tx.execute<{ acquired: boolean }>(
          sql`select pg_try_advisory_xact_lock(1263095891) as acquired`,
        );
        if (!lock?.acquired) return null;
        const now = sql`statement_timestamp()`;
        const deviceCodes = await tx.delete(deviceCode).where(lt(deviceCode.expiresAt, now));
        const assertions = await tx
          .delete(oauthClientAssertion)
          .where(lt(oauthClientAssertion.expiresAt, now));
        const verifications = await tx.delete(verification).where(lt(verification.expiresAt, now));
        return {
          deviceCodes: deviceCodes.count,
          clientAssertions: assertions.count,
          verifications: verifications.count,
        };
      });
    },
  };
}
