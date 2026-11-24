import { createApiKeyService } from "@kipivo/auth/api-keys";
import { sessionCookiePrefix } from "@kipivo/auth/env";
import { createAuthRuntime } from "@kipivo/auth/runtime";
import { createRequestIdentity } from "@kipivo/auth/session";
import { createCache } from "@kipivo/cache/factory";
import { createAccessService, createCurrentAccountQuery } from "@kipivo/core/access";
import { createBoardService } from "@kipivo/core/board";
import { createFileSpace } from "@kipivo/core/files";
import { createDatabase } from "@kipivo/db/factory";
import { log } from "@kipivo/logger";
import { createObjectStorage } from "@kipivo/storage/factory";
import { createApp } from "../app";
import type { ResourceConfig } from "../env";
import { createAuthRateLimitStorage, createRedisRateLimitStore } from "../http/rate-limit";
import { createAuthSecondaryStorage } from "./auth-storage";
import { createBoardNotifications } from "./board-watch";
import type { AppServices } from "./services";
import { cachedInstallStatus } from "./setup-status";

const sweepIntervalMs = 5 * 60_000;

type CloseResource = () => void | Promise<void>;

async function closeResources(closers: readonly CloseResource[]) {
  const results = await Promise.allSettled(closers.map((close) => Promise.resolve().then(close)));
  const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (errors.length) throw new AggregateError(errors, "API resource shutdown failed.");
}

export async function createRuntime(config: ResourceConfig) {
  const { databaseUrl, redisUrl, auth: authSettings, storage: storageConfig } = config;
  const closers: CloseResource[] = [];
  let closeAuth: CloseResource | undefined;
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= closeResources(closers));

  try {
    const database = databaseUrl ? createDatabase(databaseUrl) : null;
    if (database)
      closers.push(async () => {
        try {
          await closeAuth?.();
        } finally {
          await database.close();
        }
      });

    const cache = redisUrl ? createCache(redisUrl) : null;
    if (cache) closers.push(() => cache.close());

    const storage = storageConfig ? createObjectStorage(storageConfig) : null;
    if (storage) closers.push(() => storage.dispose());

    const services: AppServices = {
      ready: database ? () => database.ready() : undefined,
      trustProxy: config.trustProxy,
    };
    if (database && databaseUrl && authSettings) {
      const { repositories } = database;
      const files = storage ? createFileSpace(repositories.files, storage) : undefined;
      const rateLimit = cache
        ? createRedisRateLimitStore(cache, { databaseUrl, authSecret: authSettings.secret })
        : undefined;
      const secondaryStorage = cache
        ? createAuthSecondaryStorage(cache, { databaseUrl, authSecret: authSettings.secret })
        : undefined;
      const authRuntime = createAuthRuntime(
        database,
        authSettings,
        rateLimit || secondaryStorage || files
          ? {
              afterDeleteUser: files
                ? async () => {
                    try {
                      const result = await files.drainPendingDeletions();
                      if (result.failed) {
                        log.warn({
                          action: "files.pending_deletions_remaining",
                          failed: result.failed,
                        });
                      }
                    } catch (error) {
                      log.warn({ action: "files.pending_deletions_failed", error });
                    }
                  }
                : undefined,
              rateLimitStorage: rateLimit ? createAuthRateLimitStorage(rateLimit) : undefined,
              secondaryStorage,
            }
          : undefined,
      );
      const { auth, email } = authRuntime;
      closeAuth = authRuntime.close;
      await repositories.setup.initialize();

      const sweepTimer = setInterval(() => {
        void (async () => {
          if (files) {
            try {
              const result = await files.drainPendingDeletions();
              if (result.failed) {
                log.warn({ action: "files.pending_deletions_remaining", failed: result.failed });
              }
            } catch (error) {
              log.warn({ action: "files.pending_deletions_failed", error });
            }
          }
          if (repositories.cleanup) {
            try {
              await repositories.cleanup.purgeExpiredAuthRecords();
            } catch (error) {
              log.warn({ action: "auth.expired_records_purge_failed", error });
            }
          }
        })();
      }, sweepIntervalMs);
      sweepTimer.unref?.();
      closers.push(() => clearInterval(sweepTimer));
      const accounts = createAccessService(repositories.accounts, {
        enabled: email.enabled,
        send: authRuntime.sendSignInLink,
        onSessionsRevoked: authRuntime.invalidateUserSessions,
      });

      const notifications = createBoardNotifications(cache, databaseUrl, authSettings.secret);
      closers.push(notifications.close);
      const personalBoard = createBoardService(
        repositories.board,
        notifications.watcher("personal"),
      );
      const teamWatcher = notifications.watcher("team");

      services.rateLimit = rateLimit;
      services.authentication = {
        handle: (request) => auth.handler(request),
        identify: (headers, outgoing) => createRequestIdentity(auth, headers, outgoing),
        discovery: authRuntime.discovery,
        verifyOAuthRequest: authRuntime.verifyOAuthRequest,
        trustedOrigins: authSettings.trustedOrigins,
        cookiePrefix: sessionCookiePrefix(authSettings.cookieDomain),
      };
      services.procedures = {
        accounts,
        apiKeys: createApiKeyService(repositories.apiKeys, authSettings),
        audit: repositories.audit,
        board: {
          ...personalBoard,
          async save(actorId, id, board) {
            const result = await personalBoard.save(actorId, id, board);
            if (result.status === "ok") notifications.notify("personal", id);
            return result;
          },
        },
        orgBoard: {
          ...repositories.orgBoard,
          watch: (actorId, id, revision, signal) =>
            teamWatcher(id, () => repositories.orgBoard.revision(actorId, id), revision, signal),
          async save(actorId, id, board) {
            const result = await repositories.orgBoard.save(actorId, id, board);
            if (result.status === "ok") notifications.notify("team", id);
            return result;
          },
        },
        files,
        currentAccount: createCurrentAccountQuery(accounts, repositories.settings),
        settings: repositories.settings,
        email,
        setup: {
          isOpen: cachedInstallStatus(
            repositories.setup.isOpen,
            cache,
            databaseUrl,
            authSettings.secret,
          ),
          install: ({ name, email, password }) =>
            repositories.setup.install({ name, email }, async () =>
              (await auth.$context).password.hash(password),
            ),
        },
      };
    }
    return { fetch: createApp(services).fetch, close };
  } catch (cause) {
    try {
      await close();
    } catch (error) {
      throw new AggregateError([cause, error], "API startup and resource shutdown failed.");
    }
    throw cause;
  }
}

let runtime: ReturnType<typeof createRuntime> | undefined;

export function startRuntime(config: ResourceConfig) {
  return (runtime ??= createRuntime(config));
}

export async function closeRuntime() {
  await (await runtime)?.close();
}
