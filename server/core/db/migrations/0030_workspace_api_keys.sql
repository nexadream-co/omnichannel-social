CREATE TABLE "workspace_api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"key_hash" text NOT NULL,
	"key_hint" text NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_api_keys_keyHash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
ALTER TABLE "workspace_api_keys" ADD CONSTRAINT "workspace_api_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_api_keys" ADD CONSTRAINT "workspace_api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_api_keys_workspace_id_index" ON "workspace_api_keys" USING btree ("workspace_id");--> statement-breakpoint
-- Plan feature apiAccess (API & MCP keys): on for Kreator and Pro, off elsewhere. Data only; a plan edited in
-- /admin/plans that already carries the key keeps its value.
UPDATE "plans" SET "features" = "features" || jsonb_build_object('apiAccess', "id" IN ('plan-kreator', 'plan-pro'))
WHERE NOT ("features" ? 'apiAccess');
