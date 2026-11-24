import { lt, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { deviceCode, oauthClientAssertion, verification } from "./schema";

export function createCleanupRepository(db: Database) {
  return {
    async purgeExpiredAuthRecords() {
      const now = sql`statement_timestamp()`;
      const [deviceCodes, clientAssertions, verifications] = await Promise.all([
        db.delete(deviceCode).where(lt(deviceCode.expiresAt, now)).returning({ id: deviceCode.id }),
        db
          .delete(oauthClientAssertion)
          .where(lt(oauthClientAssertion.expiresAt, now))
          .returning({ id: oauthClientAssertion.id }),
        db
          .delete(verification)
          .where(lt(verification.expiresAt, now))
          .returning({ id: verification.id }),
      ]);
      return {
        deviceCodes: deviceCodes.length,
        clientAssertions: clientAssertions.length,
        verifications: verifications.length,
      };
    },
  };
}
