import type { AuditEvent } from "@kipivo/admin/audit";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { createdAt, updatedAt } from "./columns";
import { organization } from "./org";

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
    scope: text("scope", { enum: ["instance", "org", "user"] }).notNull(),
    editor: text("editor", { enum: ["system", "admin", "owner"] }).notNull(),
    defaultValue: jsonb("default_value").$type<Record<string, unknown>>(),
  },
  (t) => [
    unique().on(t.key, t.scope),
    check(
      "config_key_policy",
      sql`(${t.scope} = 'instance' AND ${t.editor} IN ('system','admin')) OR (${t.scope} = 'org' AND ${t.editor} IN ('system','admin','owner')) OR (${t.scope} = 'user' AND ${t.editor} IN ('system','owner'))`,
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

export const configOrg = pgTable(
  "config_org",
  {
    scope: text("scope").notNull().default("org"),
    orgId: text("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.key, t.scope],
      foreignColumns: [configKey.key, configKey.scope],
    }),
    check("config_org_scope", sql`${t.scope} = 'org'`),
    primaryKey({ columns: [t.orgId, t.key] }),
    check("config_org_object", sql`jsonb_typeof(${t.value}) = 'object'`),
  ],
);

export const featureFlag = pgTable(
  "feature_flag",
  {
    key: text("key").notNull(),
    scope: text("scope", { enum: ["instance", "org", "user"] }).notNull(),
    targetId: text("target_id").notNull().default(""),
    enabled: boolean("enabled").notNull(),
    description: text("description"),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.key, table.scope, table.targetId] }),
    index("feature_flag_key_idx").on(table.key),
    check("feature_flag_scope", sql`${table.scope} in ('instance', 'org', 'user')`),
  ],
);
