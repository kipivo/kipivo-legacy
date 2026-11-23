CREATE TABLE "oauth_webhook_delivery" (
	"provider_id" text NOT NULL,
	"delivery_id" text NOT NULL,
	"revoked_account_id" text,
	CONSTRAINT "oauth_webhook_delivery_provider_id_delivery_id_pk" PRIMARY KEY("provider_id","delivery_id")
);
--> statement-breakpoint
ALTER TABLE "oauth_webhook_delivery" ADD CONSTRAINT "oauth_webhook_delivery_revoked_account_id_auth_account_id_fk" FOREIGN KEY ("revoked_account_id") REFERENCES "public"."auth_account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_webhook_delivery_account_idx" ON "oauth_webhook_delivery" USING btree ("revoked_account_id");