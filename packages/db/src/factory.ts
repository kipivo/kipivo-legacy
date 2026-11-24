import { isNotNull } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { createSettingsRepository } from "./config";
import {
  user,
  session,
  account,
  oauthWebhookDelivery,
  verification,
  twoFactor,
  passkey,
  configUser,
  adminAuditLog,
  personalApiKey,
  personalBoard,
  personalFile,
  pendingFileDeletion,
} from "./schema";
import { createAccountRepository } from "./access";
import { createApiKeyRepository } from "./api-keys";
import { createAuditRepository } from "./audit";
import { createBoardRepository } from "./board";
import { createFileRepository } from "./files";
import { createSetupRepository } from "./setup";

export function createDatabase(connectionString: string) {
  const sql = postgres(connectionString, {
    max: 10,
    connect_timeout: 2.5,
    queue_timeout: 2.5,
    idle_timeout: 30,
    query_timeout: 5,
  });
  const db = drizzle(sql);
  const setup = createSetupRepository(db);
  let closing: Promise<void> | undefined;

  return {
    db,
    repositories: {
      accounts: createAccountRepository(db),
      apiKeys: createApiKeyRepository(db),
      audit: createAuditRepository(db),
      board: createBoardRepository(db),
      files: createFileRepository(db),
      setup,
      settings: createSettingsRepository(db),
    },
    async ready() {
      if (closing) return false;
      // LIMIT 0 checks required relations/columns without scanning account data.
      const [open] = await Promise.all([
        setup.isOpen(),
        db
          .select({ id: user.id })
          .from(user)
          .where(isNotNull(user.role))
          .unionAll(db.select({ id: user.id }).from(user).where(isNotNull(user.twoFactorEnabled)))
          .unionAll(db.select({ id: session.id }).from(session))
          .unionAll(db.select({ id: account.id }).from(account))
          .unionAll(db.select({ id: oauthWebhookDelivery.deliveryId }).from(oauthWebhookDelivery))
          .unionAll(db.select({ id: verification.id }).from(verification))
          .unionAll(db.select({ id: twoFactor.id }).from(twoFactor))
          .unionAll(db.select({ id: passkey.id }).from(passkey))
          .unionAll(db.select({ id: configUser.userId }).from(configUser))
          .unionAll(db.select({ id: adminAuditLog.actorId }).from(adminAuditLog))
          .unionAll(db.select({ id: personalApiKey.userId }).from(personalApiKey))
          .unionAll(db.select({ id: personalBoard.userId }).from(personalBoard))
          .unionAll(db.select({ id: personalFile.userId }).from(personalFile))
          .unionAll(db.select({ id: pendingFileDeletion.storageKey }).from(pendingFileDeletion))
          .limit(0),
      ]);
      return open !== undefined;
    },
    close() {
      return (closing ??= sql.end());
    },
  };
}

export type Database = PostgresJsDatabase & { $client: Sql };

export type SettingsRepository = ReturnType<typeof createSettingsRepository>;
