import { createEmailRepository } from "@kipivo/db/email";
import type { createDatabase } from "@kipivo/db/factory";
import { createEmailSender } from "@kipivo/email/factory";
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
  },
) {
  const email = createEmailRepository(database.db, settings.secret);
  const sender = createEmailSender(email.delivery);
  const secondaryStorage = options?.secondaryStorage;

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
    enqueue: sender.enqueue,
    isLastAdmin: database.repositories.accounts.isLastAdmin,
    deleteAccount: database.repositories.accounts.deleteAccount,
    afterDeleteUser: options?.afterDeleteUser,
    rateLimitStorage: options?.rateLimitStorage,
    secondaryStorage,
  });
  return {
    auth,
    discovery: createOAuthDiscoveryHandlers(auth, settings.baseURL),
    verifyOAuthRequest: createOAuthResourceVerifier(auth, settings.baseURL),
    email,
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
    close: sender.close,
  };
}
