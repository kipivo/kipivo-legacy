import type { PersonalBoard } from "@kipivo/account/board";
import { maxFileBytes } from "@kipivo/account/files";
import type { AuditEvent } from "@kipivo/admin/audit";
import { accountRoles, defaultAccountRole } from "@kipivo/rbac";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  unique,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const accountRole = pgEnum("account_role", accountRoles);

const date = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => date("created_at").defaultNow().notNull();
const updatedAt = () =>
  date("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull();

export const user = pgTable("auth_user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
  image: text("image"),
  role: accountRole("role").default(defaultAccountRole).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const personalApiKey = pgTable(
  "personal_api_key",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    digest: text("digest").notNull().unique(),
    suffix: text("suffix").notNull(),
    emailVerified: boolean("email_verified").notNull(),
    createdAt: createdAt(),
    expiresAt: date("expires_at").notNull(),
  },
  (table) => [index("personal_api_key_user_id_idx").on(table.userId)],
);

export const personalBoard = pgTable(
  "personal_board",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    tasks: jsonb("tasks").$type<PersonalBoard["tasks"]>().notNull(),
  },
  (table) => [
    check("personal_board_revision", sql`${table.revision} > 0`),
    check("personal_board_tasks", sql`jsonb_typeof(${table.tasks}) = 'array'`),
  ],
);

export const personalFile = pgTable(
  "personal_file",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    createdAt: date("created_at").notNull(),
  },
  (table) => [
    index("personal_file_user_created_id_idx").on(table.userId, table.createdAt, table.id),
    check("personal_file_size", sql`${table.size} between 0 and ${sql.raw(String(maxFileBytes))}`),
  ],
);

export const pendingFileDeletion = pgTable(
  "pending_file_deletion",
  {
    storageKey: text("storage_key").primaryKey(),
    createdAt: createdAt(),
  },
  (table) => [index("pending_file_deletion_created_at_idx").on(table.createdAt)],
);

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: bigint("id", { mode: "bigint" }).generatedAlwaysAsIdentity().primaryKey(),
    createdAt: createdAt(),
    actorId: text("actor_id").notNull(),
    event: jsonb("event").$type<AuditEvent>().notNull(),
  },
  (t) => [index("admin_audit_log_action_id_idx").on(sql`(${t.event}->>'action')`, t.id)],
);

export const configKey = pgTable(
  "config_key",
  {
    key: text("key").primaryKey(),
    scope: text("scope", { enum: ["instance", "user"] }).notNull(),
    editor: text("editor", { enum: ["system", "admin", "owner"] }).notNull(),
    defaultValue: jsonb("default_value").$type<Record<string, unknown>>(),
  },
  (t) => [
    unique().on(t.key, t.scope),
    check(
      "config_key_policy",
      sql`(${t.scope} = 'instance' AND ${t.editor} IN ('system','admin')) OR (${t.scope} = 'user' AND ${t.editor} IN ('system','owner'))`,
    ),
    check(
      "config_key_default",
      sql`${t.defaultValue} IS NULL OR jsonb_typeof(${t.defaultValue}) = 'object'`,
    ),
  ],
);

export const configApp = pgTable(
  "config_app",
  {
    scope: text("scope").notNull().default("instance"),
    key: text("key").primaryKey(),
    value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  },
  ({ key, value, scope }) => [
    foreignKey({
      columns: [key, scope],
      foreignColumns: [configKey.key, configKey.scope],
    }),
    check("config_app_scope", sql`${scope} = 'instance'`),
    check("config_app_object", sql`jsonb_typeof(${value}) = 'object'`),
    check(
      "config_app_admin_setup_state",
      sql`${key} <> 'admin_setup' OR ${value} IN ('{"status":"pending"}'::jsonb, '{"status":"closed"}'::jsonb)`,
    ),
  ],
);

export const configUser = pgTable(
  "config_user",
  {
    scope: text("scope").notNull().default("user"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.key, t.scope],
      foreignColumns: [configKey.key, configKey.scope],
    }),
    check("config_user_scope", sql`${t.scope} = 'user'`),
    primaryKey({ columns: [t.userId, t.key] }),
    check("config_user_object", sql`jsonb_typeof(${t.value}) = 'object'`),
  ],
);

export const session = pgTable(
  "auth_session",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    expiresAt: date("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("auth_session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "auth_account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: date("access_token_expires_at"),
    refreshTokenExpiresAt: date("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("auth_account_user_id_idx").on(table.userId),
    uniqueIndex("auth_account_provider_account_idx").on(table.providerId, table.accountId),
  ],
);

export const oauthWebhookDelivery = pgTable(
  "oauth_webhook_delivery",
  {
    providerId: text("provider_id").notNull(),
    deliveryId: text("delivery_id").notNull(),
    revokedAccountId: text("revoked_account_id").references(() => account.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    primaryKey({ columns: [table.providerId, table.deliveryId] }),
    index("oauth_webhook_delivery_account_idx").on(table.revokedAccountId),
  ],
);

export const verification = pgTable(
  "auth_verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: date("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("auth_verification_identifier_idx").on(table.identifier)],
);

export const twoFactor = pgTable(
  "auth_two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true).notNull(),
    failedVerificationCount: integer("failed_verification_count").default(0).notNull(),
    lockedUntil: date("locked_until"),
  },
  (table) => [
    index("auth_two_factor_secret_idx").on(table.secret),
    index("auth_two_factor_user_id_idx").on(table.userId),
  ],
);

export const passkey = pgTable(
  "auth_passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: date("created_at").defaultNow(),
    aaguid: text("aaguid"),
  },
  (table) => [
    index("auth_passkey_user_id_idx").on(table.userId),
    index("auth_passkey_credential_id_idx").on(table.credentialID),
  ],
);
