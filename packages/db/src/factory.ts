import { isNotNull, sql as expression } from "drizzle-orm";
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
  jwks,
  deviceCode,
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
  organization,
  orgBoard,
  member,
  invitation,
  configUser,
  adminAuditLog,
  personalApiKey,
  personalBoard,
  personalFile,
  pendingFileDeletion,
  personalFileUpload,
  authEmailJob,
  backgroundJob,
  scheduledJob,
  configOrg,
  featureFlag,
  secretEntry,
} from "./schema";
import { createAccountRepository } from "./access";
import { createApiKeyRepository } from "./api-keys";
import { createAuditRepository } from "./audit";
import { createBackgroundJobRepository } from "./background-jobs";
import { createBoardRepository } from "./board";
import { createCleanupRepository } from "./cleanup";
import { createFeatureFlagRepository } from "./feature-flags";
import { createFileRepository } from "./files";
import { createJobRepository } from "./jobs";
import { createOrgBoardRepository } from "./org-board";
import { createSecretRepository } from "./secrets";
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
      orgBoard: createOrgBoardRepository(db),
      cleanup: createCleanupRepository(db),
      files: createFileRepository(db),
      jobs: createJobRepository(db),
      backgroundJobs: createBackgroundJobRepository(db),
      featureFlags: createFeatureFlagRepository(db),
      secrets: createSecretRepository(db),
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
          .unionAll(
            db
              .select({ id: session.id })
              .from(session)
              .where(isNotNull(session.activeOrganizationId)),
          )
          .unionAll(db.select({ id: account.id }).from(account))
          .unionAll(db.select({ id: oauthWebhookDelivery.deliveryId }).from(oauthWebhookDelivery))
          .unionAll(db.select({ id: verification.id }).from(verification))
          .unionAll(db.select({ id: twoFactor.id }).from(twoFactor))
          .unionAll(db.select({ id: passkey.id }).from(passkey))
          .unionAll(db.select({ id: jwks.id }).from(jwks))
          .unionAll(db.select({ id: deviceCode.id }).from(deviceCode))
          .unionAll(db.select({ id: oauthClient.id }).from(oauthClient))
          .unionAll(db.select({ id: oauthResource.id }).from(oauthResource))
          .unionAll(db.select({ id: oauthClientResource.id }).from(oauthClientResource))
          .unionAll(db.select({ id: oauthRefreshToken.id }).from(oauthRefreshToken))
          .unionAll(db.select({ id: oauthAccessToken.id }).from(oauthAccessToken))
          .unionAll(db.select({ id: oauthConsent.id }).from(oauthConsent))
          .unionAll(db.select({ id: oauthClientAssertion.id }).from(oauthClientAssertion))
          .unionAll(db.select({ id: organization.id }).from(organization))
          .unionAll(db.select({ id: orgBoard.orgId }).from(orgBoard))
          .unionAll(db.select({ id: member.id }).from(member))
          .unionAll(db.select({ id: invitation.id }).from(invitation))
          .unionAll(db.select({ id: configUser.userId }).from(configUser))
          .unionAll(db.select({ id: adminAuditLog.actorId }).from(adminAuditLog))
          .unionAll(db.select({ id: personalApiKey.userId }).from(personalApiKey))
          .unionAll(db.select({ id: personalBoard.userId }).from(personalBoard))
          .unionAll(db.select({ id: personalFile.userId }).from(personalFile))
          .unionAll(
            db
              .select({ id: expression<string>`${personalFileUpload.id}::text` })
              .from(personalFileUpload),
          )
          .unionAll(
            db
              .select({ id: pendingFileDeletion.storageKey })
              .from(pendingFileDeletion)
              .where(isNotNull(pendingFileDeletion.availableAt)),
          )
          .unionAll(
            db.select({ id: expression<string>`${authEmailJob.id}::text` }).from(authEmailJob),
          )
          .unionAll(
            db.select({ id: expression<string>`${backgroundJob.id}::text` }).from(backgroundJob),
          )
          .unionAll(db.select({ id: scheduledJob.name }).from(scheduledJob))
          .unionAll(db.select({ id: configOrg.orgId }).from(configOrg))
          .unionAll(db.select({ id: featureFlag.key }).from(featureFlag))
          .unionAll(
            db.select({ id: expression<string>`${secretEntry.id}::text` }).from(secretEntry),
          )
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
