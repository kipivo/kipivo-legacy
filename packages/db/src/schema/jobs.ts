import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, date } from "./columns";

export const authEmailJob = pgTable(
  "auth_email_job",
  {
    id: uuid("id").primaryKey(),
    payload: text("payload"),
    status: text("status", { enum: ["pending", "sent", "failed"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: date("expires_at").notNull(),
    availableAt: date("available_at").notNull().defaultNow(),
    leaseToken: uuid("lease_token"),
    leaseUntil: date("lease_until"),
    createdAt: createdAt(),
    finishedAt: date("finished_at"),
    failure: text("failure", { enum: ["expired", "attempts", "provider", "disabled", "payload"] }),
  },
  (table) => [
    index("auth_email_job_available_idx")
      .on(table.availableAt, table.id)
      .where(sql`${table.status} = 'pending'`),
    index("auth_email_job_expires_idx")
      .on(table.expiresAt)
      .where(sql`${table.status} = 'pending'`),
    index("auth_email_job_finished_idx")
      .on(table.finishedAt)
      .where(sql`${table.finishedAt} is not null`),
    check("auth_email_job_status", sql`${table.status} in ('pending', 'sent', 'failed')`),
    check("auth_email_job_attempts", sql`${table.attempts} >= 0`),
    check(
      "auth_email_job_lease",
      sql`(${table.leaseToken} is null) = (${table.leaseUntil} is null)`,
    ),
    check(
      "auth_email_job_lifecycle",
      sql`
      (${table.status} = 'pending' and ${table.payload} is not null and ${table.finishedAt} is null)
      or (${table.status} <> 'pending' and ${table.payload} is null and ${table.finishedAt} is not null and ${table.leaseToken} is null)
    `,
    ),
  ],
);
