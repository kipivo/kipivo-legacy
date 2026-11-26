import { createRawCipher } from "@kipivo/secrets/envelope";
import { z } from "zod";
import { emailSettingsInput, type EmailSettingsInput } from "./settings";

export function createEmailCipher(secret: string, scope: string) {
  return createRawCipher(secret, scope);
}

export const storedEmailSettings = z.strictObject({
  enabled: z.boolean(),
  from: z.email().nullable(),
  sealedKey: z.string().min(1).nullable(),
});
type StoredSettings = z.infer<typeof storedEmailSettings>;
export const redactEmailSettings = (value: StoredSettings) => ({
  enabled: value.enabled,
  from: value.from,
  hasApiKey: value.sealedKey !== null,
});

export function createEmailConfig(secret: string) {
  const cipher = createEmailCipher(secret, "email/resend/api-key/v1");
  return {
    delivery(value: StoredSettings) {
      return value.enabled && value.from && value.sealedKey
        ? { from: value.from, apiKey: cipher.open(value.sealedKey) }
        : null;
    },
    update(previous: StoredSettings, input: EmailSettingsInput): StoredSettings | null {
      const { enabled, from, apiKey } = emailSettingsInput.parse(input);
      const sealedKey =
        apiKey === undefined ? previous.sealedKey : apiKey === null ? null : cipher.seal(apiKey);
      return enabled && (!from || !sealedKey) ? null : { enabled, from, sealedKey };
    },
  };
}
