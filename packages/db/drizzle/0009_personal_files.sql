CREATE TABLE "personal_file" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "personal_file_size" CHECK ("personal_file"."size" between 0 and 26214400)
);
--> statement-breakpoint
ALTER TABLE "personal_file" ADD CONSTRAINT "personal_file_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_file_user_created_id_idx" ON "personal_file" USING btree ("user_id","created_at","id");