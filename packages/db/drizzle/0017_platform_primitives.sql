CREATE TABLE "background_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"idempotency_key" text,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "background_job_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "background_job_status" CHECK ("background_job"."status" in ('pending', 'completed', 'failed', 'dead')),
	CONSTRAINT "background_job_attempts" CHECK ("background_job"."attempts" >= 0 and "background_job"."max_attempts" > 0),
	CONSTRAINT "background_job_lease" CHECK (("background_job"."lease_token" is null) = ("background_job"."lease_until" is null))
);
--> statement-breakpoint
CREATE TABLE "config_org" (
	"scope" text DEFAULT 'org' NOT NULL,
	"org_id" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	CONSTRAINT "config_org_org_id_key_pk" PRIMARY KEY("org_id","key"),
	CONSTRAINT "config_org_scope" CHECK ("config_org"."scope" = 'org'),
	CONSTRAINT "config_org_object" CHECK (jsonb_typeof("config_org"."value") = 'object')
);
--> statement-breakpoint
CREATE TABLE "feature_flag" (
	"key" text NOT NULL,
	"scope" text NOT NULL,
	"target_id" text DEFAULT '' NOT NULL,
	"enabled" boolean NOT NULL,
	"description" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feature_flag_key_scope_target_id_pk" PRIMARY KEY("key","scope","target_id"),
	CONSTRAINT "feature_flag_scope" CHECK ("feature_flag"."scope" in ('instance', 'org', 'user'))
);
--> statement-breakpoint
CREATE TABLE "scheduled_job" (
	"name" text PRIMARY KEY NOT NULL,
	"interval_ms" integer NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"last_status" text,
	"last_error" text,
	CONSTRAINT "scheduled_job_interval" CHECK ("scheduled_job"."interval_ms" > 0),
	CONSTRAINT "scheduled_job_lease" CHECK (("scheduled_job"."lease_token" is null) = ("scheduled_job"."lease_until" is null))
);
--> statement-breakpoint
CREATE TABLE "secret_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"owner_id" text DEFAULT '' NOT NULL,
	"name" text NOT NULL,
	"sealed_value" text NOT NULL,
	"key_version" text NOT NULL,
	"suffix" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "config_key" DROP CONSTRAINT "config_key_policy";--> statement-breakpoint
ALTER TABLE "personal_api_key" ADD COLUMN "scopes" text[];--> statement-breakpoint
ALTER TABLE "personal_api_key" ADD COLUMN "last_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "config_org" ADD CONSTRAINT "config_org_org_id_auth_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."auth_organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_org" ADD CONSTRAINT "config_org_key_scope_config_key_key_scope_fk" FOREIGN KEY ("key","scope") REFERENCES "public"."config_key"("key","scope") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "background_job_claim_idx" ON "background_job" USING btree ("priority","available_at","id") WHERE "background_job"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "background_job_type_status_idx" ON "background_job" USING btree ("type","status");--> statement-breakpoint
CREATE INDEX "feature_flag_key_idx" ON "feature_flag" USING btree ("key");--> statement-breakpoint
CREATE INDEX "scheduled_job_next_run_idx" ON "scheduled_job" USING btree ("next_run_at");--> statement-breakpoint
CREATE UNIQUE INDEX "secret_entry_scope_owner_name_uidx" ON "secret_entry" USING btree ("scope","owner_id","name");--> statement-breakpoint
CREATE INDEX "secret_entry_scope_owner_idx" ON "secret_entry" USING btree ("scope","owner_id");--> statement-breakpoint
ALTER TABLE "config_key" ADD CONSTRAINT "config_key_policy" CHECK (("config_key"."scope" = 'instance' AND "config_key"."editor" IN ('system','admin')) OR ("config_key"."scope" = 'org' AND "config_key"."editor" IN ('system','admin','owner')) OR ("config_key"."scope" = 'user' AND "config_key"."editor" IN ('system','owner')));