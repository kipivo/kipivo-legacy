CREATE TABLE "org_board" (
	"org_id" text PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"tasks" jsonb NOT NULL,
	CONSTRAINT "org_board_revision" CHECK ("org_board"."revision" > 0),
	CONSTRAINT "org_board_tasks" CHECK (jsonb_typeof("org_board"."tasks") = 'array')
);
--> statement-breakpoint
ALTER TABLE "org_board" ADD CONSTRAINT "org_board_org_id_auth_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."auth_organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_member_org_user_uidx" ON "auth_member" USING btree ("organization_id","user_id");