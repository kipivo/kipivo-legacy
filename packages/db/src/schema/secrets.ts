import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, date, updatedAt } from "./columns";

export const secretEntry = pgTable(
  "secret_entry",
  {
    id: uuid("id").primaryKey(),
    scope: text("scope", { enum: ["instance", "org", "user"] }).notNull(),
    ownerId: text("owner_id").notNull().default(""),
    name: text("name").notNull(),
    sealedValue: text("sealed_value").notNull(),
    keyVersion: text("key_version").notNull(),
    suffix: text("suffix").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    lastUsedAt: date("last_used_at"),
  },
  (table) => [
    uniqueIndex("secret_entry_scope_owner_name_uidx").on(table.scope, table.ownerId, table.name),
    index("secret_entry_scope_owner_idx").on(table.scope, table.ownerId),
  ],
);
