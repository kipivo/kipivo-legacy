import { accountId, accountProfile } from "@kipivo/account";
import { accountRoles } from "@kipivo/rbac";
import { z } from "zod";

export const maxQueryLength = 128;
const pageSize = z.int().min(1).max(100);
const directoryRole = z.enum(accountRoles);
export const emailVerification = z.enum(["verified", "unverified"]);

export const directoryListInput = z.object({
  cursor: accountId.optional(),
  limit: pageSize.optional(),
  role: directoryRole.optional(),
  verification: emailVerification.optional(),
  query: z
    .string()
    .trim()
    .max(maxQueryLength)
    .refine((text) => !text.includes("\u0000"), "Invalid search text")
    .optional(),
});
export const directorySettings = z.strictObject({ pageSize });
export const accountDetails = accountProfile.extend({
  role: directoryRole,
  emailVerified: z.boolean(),
  createdAt: z.iso.datetime(),
  signInMethods: z.array(z.string()),
  activeSessions: z.int().nonnegative(),
});

export const revokedAccountSessions = z.object({ revoked: z.int().nonnegative() });

export type AccountDetails = z.infer<typeof accountDetails>;
export type DirectoryListInput = z.output<typeof directoryListInput>;
export type DirectorySettings = z.output<typeof directorySettings>;
