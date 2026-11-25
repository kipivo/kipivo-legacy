import type { PersonalBoard } from "@kipivo/account/board";
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { createdAt, date } from "./columns";

export const organization = pgTable("auth_organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  createdAt: createdAt(),
  metadata: text("metadata"),
});

export const orgBoard = pgTable(
  "org_board",
  {
    orgId: text("org_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    tasks: jsonb("tasks").$type<PersonalBoard["tasks"]>().notNull(),
  },
  (table) => [
    check("org_board_revision", sql`${table.revision} > 0`),
    check("org_board_tasks", sql`jsonb_typeof(${table.tasks}) = 'array'`),
  ],
);

export const member = pgTable(
  "auth_member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").default("member").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("auth_member_organization_id_idx").on(table.organizationId),
    index("auth_member_user_id_idx").on(table.userId),
    uniqueIndex("auth_member_org_user_uidx").on(table.organizationId, table.userId),
  ],
);

export const invitation = pgTable(
  "auth_invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").default("pending").notNull(),
    expiresAt: date("expires_at").notNull(),
    createdAt: createdAt(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("auth_invitation_organization_id_idx").on(table.organizationId),
    index("auth_invitation_email_idx").on(table.email),
  ],
);
