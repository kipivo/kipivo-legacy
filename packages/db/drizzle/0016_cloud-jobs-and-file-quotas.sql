CREATE TABLE "auth_email_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payload" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"failure" text,
	CONSTRAINT "auth_email_job_status" CHECK ("auth_email_job"."status" in ('pending', 'sent', 'failed')),
	CONSTRAINT "auth_email_job_attempts" CHECK ("auth_email_job"."attempts" >= 0),
	CONSTRAINT "auth_email_job_lease" CHECK (("auth_email_job"."lease_token" is null) = ("auth_email_job"."lease_until" is null)),
	CONSTRAINT "auth_email_job_lifecycle" CHECK (
      ("auth_email_job"."status" = 'pending' and "auth_email_job"."payload" is not null and "auth_email_job"."finished_at" is null)
      or ("auth_email_job"."status" <> 'pending' and "auth_email_job"."payload" is null and "auth_email_job"."finished_at" is not null and "auth_email_job"."lease_token" is null)
    )
);
--> statement-breakpoint
CREATE TABLE "personal_file_upload" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text,
	"size" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "personal_file_upload_size" CHECK ("personal_file_upload"."size" between 0 and 26214400)
);
--> statement-breakpoint
ALTER TABLE "pending_file_deletion" ADD COLUMN "available_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "pending_file_deletion" ADD COLUMN "lease_token" uuid;--> statement-breakpoint
ALTER TABLE "pending_file_deletion" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "personal_file_upload" ADD CONSTRAINT "personal_file_upload_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_email_job_available_idx" ON "auth_email_job" USING btree ("available_at","id") WHERE "auth_email_job"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "auth_email_job_expires_idx" ON "auth_email_job" USING btree ("expires_at") WHERE "auth_email_job"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "auth_email_job_finished_idx" ON "auth_email_job" USING btree ("finished_at") WHERE "auth_email_job"."finished_at" is not null;--> statement-breakpoint
CREATE INDEX "personal_file_upload_user_expiry_idx" ON "personal_file_upload" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "personal_file_upload_expiry_idx" ON "personal_file_upload" USING btree ("expires_at","id");--> statement-breakpoint
CREATE INDEX "pending_file_deletion_available_idx" ON "pending_file_deletion" USING btree ("available_at","storage_key");