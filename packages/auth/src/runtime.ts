import { createEmailRepository } from "@kipivo/db/email";
import type { createDatabase } from "@kipivo/db/factory";
import { createEmailQueue } from "@kipivo/email/factory";
import { startJobWorker } from "@kipivo/shared/job-worker";
import type { AuthSettings } from "./env";
import {
  createAuth,
  createOAuthDiscoveryHandlers,
  createOAuthResourceVerifier,
  type AuthRateLimitStorage,
  type AuthSecondaryStorage,
} from "./factory";

export function createAuthRuntime(
  database: ReturnType<typeof createDatabase>,
  settings: AuthSettings,
  options?: {
    afterDeleteUser?: (userId: string) => Promise<void>;
    rateLimitStorage?: AuthRateLimitStorage;
    secondaryStorage?: AuthSecondaryStorage;
    manageEmailJobs?: boolean;
    notifyEmailJobs?: () => void;
  },
) {
  const email = createEmailRepository(database.db, settings.secret);
  const secondaryStorage = options?.secondaryStorage;
  let worker: ReturnType<typeof startJobWorker> | undefined;
  const emailJobs = createEmailQueue({
    jobs: database.repositories.jobs,
    secret: settings.secret,
    load: email.delivery,
    notify() {
      worker?.wake();
      options?.notifyEmailJobs?.();
    },
  });

  async function invalidateUserSessions(userId: string, tokens: readonly string[]) {
    if (!secondaryStorage) return;
    const keys = new Set(tokens);
    const cached = await secondaryStorage.get(`active-sessions-${userId}`);
    if (cached) {
      try {
        const entries = JSON.parse(cached) as unknown;
        if (Array.isArray(entries)) {
          for (const entry of entries) {
            if (entry && typeof entry === "object" && typeof entry.token === "string") {
              keys.add(entry.token);
            }
          }
        }
      } catch {
        // Ignore malformed cached list; still clear the list key and explicitly revoked tokens.
      }
    }
    await Promise.all([
      secondaryStorage.delete(`active-sessions-${userId}`),
      ...[...keys].map((token) => secondaryStorage.delete(token)),
    ]);
  }

  const auth = createAuth({
    ...settings,
    database: database.db,
    isSetupOpen: database.repositories.setup.isOpen,
    emailEnabled: email.enabled,
    enqueue: emailJobs.enqueue,
    isLastAdmin: database.repositories.accounts.isLastAdmin,
    deleteAccount: database.repositories.accounts.deleteAccount,
    afterDeleteUser: options?.afterDeleteUser,
    rateLimitStorage: options?.rateLimitStorage,
    secondaryStorage,
  });
  if (options?.manageEmailJobs !== false) {
    worker = startJobWorker(emailJobs.drain, {
      intervalMs: 2_500,
      onError: () => console.error("Authentication email queue could not be processed."),
    });
  }
  return {
    auth,
    discovery: createOAuthDiscoveryHandlers(auth, settings.baseURL),
    verifyOAuthRequest: createOAuthResourceVerifier(auth, settings.baseURL),
    email,
    emailJobs,
    invalidateUserSessions,
    async sendSignInLink(address: string) {
      try {
        const result = await auth.api.signInMagicLink({
          headers: new Headers({ Origin: new URL(settings.baseURL).origin }),
          body: { email: address, callbackURL: "/", errorCallbackURL: "/magic-link" },
        });
        return result.status;
      } catch {
        // The caller reports an unavailable request without logging verification data.
        return false;
      }
    },
    async close() {
      await worker?.close();
    },
  };
}
