import { createEmailRepository } from "@kipivo/db/email";
import type { createDatabase } from "@kipivo/db/factory";
import { createEmailSender } from "@kipivo/email/factory";
import type { AuthSettings } from "./env";
import { createAuth } from "./factory";

export function createAuthRuntime(
  database: ReturnType<typeof createDatabase>,
  settings: AuthSettings,
) {
  const email = createEmailRepository(database.db, settings.secret);
  const sender = createEmailSender(email.delivery);
  const auth = createAuth({
    ...settings,
    database: database.db,
    isSetupOpen: database.repositories.setup.isOpen,
    emailEnabled: email.enabled,
    enqueue: sender.enqueue,
  });
  return {
    auth,
    email,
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
