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
  return { auth, email, close: sender.close };
}
