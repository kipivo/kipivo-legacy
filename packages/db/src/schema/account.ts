import type { PersonalBoard } from "@kipivo/account/board";
import { maxFileBytes } from "@kipivo/account/files";
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { createdAt, date } from "./columns";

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
    scopes: text("scopes").array(),
    lastUsedAt: date("last_used_at"),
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

export const personalFileUpload = pgTable(
  "personal_file_upload",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    size: integer("size").notNull(),
    expiresAt: date("expires_at").notNull(),
  },
  (table) => [
    index("personal_file_upload_user_expiry_idx").on(table.userId, table.expiresAt),
    index("personal_file_upload_expiry_idx").on(table.expiresAt, table.id),
    check(
      "personal_file_upload_size",
      sql`${table.size} between 0 and ${sql.raw(String(maxFileBytes))}`,
    ),
  ],
);

export const pendingFileDeletion = pgTable(
  "pending_file_deletion",
  {
    storageKey: text("storage_key").primaryKey(),
    createdAt: createdAt(),
    availableAt: date("available_at").defaultNow().notNull(),
    leaseToken: uuid("lease_token"),
    attempts: integer("attempts").default(0).notNull(),
  },
  (table) => [
    index("pending_file_deletion_created_at_idx").on(table.createdAt),
    index("pending_file_deletion_available_idx").on(table.availableAt, table.storageKey),
  ],
);
