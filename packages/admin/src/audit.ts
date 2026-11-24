import { accountId } from "@kipivo/account";
import { accountRoles } from "@kipivo/rbac";
import { z } from "zod";

const roleChanged = "account.role_changed";
const sessionsRevoked = "account.sessions_revoked";
export const signInLinkRequested = "account.sign_in_link_requested";
const directorySaved = "settings.directory_saved";
const emailSaved = "settings.email_saved";
const auditId = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((value) => value.length < 19 || value <= "9223372036854775807");

export const auditAction = z.enum([
  roleChanged,
  sessionsRevoked,
  signInLinkRequested,
  directorySaved,
  emailSaved,
]);
const auditEvent = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal(roleChanged),
    targetId: accountId,
    before: z.enum(accountRoles),
    after: z.enum(accountRoles),
  }),
  z.strictObject({
    action: z.literal(sessionsRevoked),
    targetId: accountId,
    count: z.int().positive(),
  }),
  z.strictObject({
    action: z.literal(signInLinkRequested),
    targetId: accountId,
  }),
  z.strictObject({
    action: z.literal(directorySaved),
    pageSize: z.int().min(1).max(100),
  }),
  z.strictObject({
    action: z.literal(emailSaved),
    enabled: z.boolean(),
    hasApiKey: z.boolean(),
  }),
]);

export const auditListInput = z.object({
  action: auditAction.optional(),
  cursor: auditId.optional(),
  limit: z.int().min(1).max(50).optional(),
});

export const auditPage = z.object({
  items: z.array(
    z.object({
      id: auditId,
      createdAt: z.iso.datetime(),
      actorId: accountId,
      actorName: z.string().nullable(),
      targetName: z.string().nullable(),
      event: auditEvent,
    }),
  ),
  nextCursor: auditId.nullable(),
});

export type AuditAction = z.infer<typeof auditAction>;
export type AuditEvent = z.infer<typeof auditEvent>;
export type AuditListInput = z.infer<typeof auditListInput>;
export type AuditPage = z.infer<typeof auditPage>;
