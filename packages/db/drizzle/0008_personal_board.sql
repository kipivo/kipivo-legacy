CREATE TABLE "personal_board" (
	"user_id" text PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"tasks" jsonb NOT NULL,
	CONSTRAINT "personal_board_revision" CHECK ("personal_board"."revision" > 0),
	CONSTRAINT "personal_board_tasks" CHECK (jsonb_typeof("personal_board"."tasks") = 'array')
);
--> statement-breakpoint
ALTER TABLE "personal_board" ADD CONSTRAINT "personal_board_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;