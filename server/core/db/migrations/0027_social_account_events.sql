CREATE TYPE "public"."social_account_event_actor" AS ENUM('creator', 'staff', 'system', 'platform');--> statement-breakpoint
CREATE TYPE "public"."social_account_event_kind" AS ENUM('connected', 'reconnected', 'connect_failed', 'disconnected', 'needs_reauth', 'revoked_by_platform', 'disabled_by_plan', 'reactivated', 'workspace_deleted');--> statement-breakpoint
CREATE TABLE "social_account_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"social_account_id" text,
	"platform" "platform" NOT NULL,
	"kind" "social_account_event_kind" NOT NULL,
	"actor" "social_account_event_actor" NOT NULL,
	"reason" text,
	"username" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_account_events" ADD CONSTRAINT "social_account_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_account_events" ADD CONSTRAINT "social_account_events_workspace_id_social_account_id_social_accounts_workspace_id_id_fk" FOREIGN KEY ("workspace_id","social_account_id") REFERENCES "public"."social_accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_account_events_created_at_index" ON "social_account_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "social_account_events_workspace_id_created_at_index" ON "social_account_events" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "social_account_events_social_account_id_created_at_index" ON "social_account_events" USING btree ("social_account_id","created_at");--> statement-breakpoint
CREATE INDEX "social_account_events_platform_kind_created_at_index" ON "social_account_events" USING btree ("platform","kind","created_at");--> statement-breakpoint
-- Starting history: every existing account gets the "connected" event it would have logged (same time, same name).
INSERT INTO "social_account_events" ("id", "workspace_id", "social_account_id", "platform", "kind", "actor", "username", "created_at")
SELECT gen_random_uuid()::text, "workspace_id", "id", "platform", 'connected', 'creator', "username", "created_at" FROM "social_accounts";--> statement-breakpoint
-- Menu: "Pelacakan koneksi" under Operasional, right after "Kesehatan akun sosial" (the seed carries the same row).
UPDATE "menus" SET "order" = "order" + 1 WHERE "parent_id" = 'menu-operations' AND "order" >= 2
AND NOT EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-social-connections');--> statement-breakpoint
INSERT INTO "menus" ("id", "parent_id", "label", "slug", "path", "icon", "permission_key", "order")
SELECT 'menu-social-connections', 'menu-operations', 'Pelacakan koneksi', 'social-connections', '/admin/social-connections', 'i-lucide-cable', 'channels.read', 2
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-operations')
ON CONFLICT DO NOTHING;
