import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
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

export const backgroundJob = pgTable(
  "background_job",
  {
    id: uuid("id").primaryKey(),
    type: text("type").notNull(),
    idempotencyKey: text("idempotency_key").unique(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status", { enum: ["pending", "completed", "failed", "dead"] })
      .notNull()
      .default("pending"),
    priority: integer("priority").notNull().default(0),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    availableAt: date("available_at").notNull().defaultNow(),
    expiresAt: date("expires_at"),
    leaseToken: uuid("lease_token"),
    leaseUntil: date("lease_until"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    finishedAt: date("finished_at"),
  },
  (table) => [
    index("background_job_claim_idx")
      .on(table.priority, table.availableAt, table.id)
      .where(sql`${table.status} = 'pending'`),
    index("background_job_type_status_idx").on(table.type, table.status),
    check(
      "background_job_status",
      sql`${table.status} in ('pending', 'completed', 'failed', 'dead')`,
    ),
    check("background_job_attempts", sql`${table.attempts} >= 0 and ${table.maxAttempts} > 0`),
    check(
      "background_job_lease",
      sql`(${table.leaseToken} is null) = (${table.leaseUntil} is null)`,
    ),
  ],
);

export const scheduledJob = pgTable(
  "scheduled_job",
  {
    name: text("name").primaryKey(),
    intervalMs: integer("interval_ms").notNull(),
    nextRunAt: date("next_run_at").notNull().defaultNow(),
    leaseToken: uuid("lease_token"),
    leaseUntil: date("lease_until"),
    lastRunAt: date("last_run_at"),
    lastStatus: text("last_status", { enum: ["ok", "error"] }),
    lastError: text("last_error"),
  },
  (table) => [
    index("scheduled_job_next_run_idx").on(table.nextRunAt),
    check("scheduled_job_interval", sql`${table.intervalMs} > 0`),
    check(
      "scheduled_job_lease",
      sql`(${table.leaseToken} is null) = (${table.leaseUntil} is null)`,
    ),
  ],
);
