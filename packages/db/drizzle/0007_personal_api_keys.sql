CREATE TABLE "personal_api_key" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"digest" text NOT NULL,
	"suffix" text NOT NULL,
	"email_verified" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "personal_api_key_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
ALTER TABLE "personal_api_key" ADD CONSTRAINT "personal_api_key_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_api_key_user_id_idx" ON "personal_api_key" USING btree ("user_id");