import { z } from "zod";

const apiKeyName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((name) => !name.includes("\u0000"));
export const apiKeyInput = z.strictObject({ name: apiKeyName });
export const apiKeyId = z.strictObject({ id: z.uuid() });
export const apiKey = apiKeyInput.extend({
  id: z.uuid(),
  suffix: z.string().length(4),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  active: z.boolean(),
});
export const createdApiKey = apiKey.extend({ key: z.string() });
export const exchangedAccessToken = z.object({
  access_token: z.string(),
  token_type: z.literal("Bearer"),
  expires_in: z.int().positive(),
});
