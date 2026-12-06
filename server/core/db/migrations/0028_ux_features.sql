CREATE TYPE "public"."link_health" AS ENUM('unknown', 'ok', 'broken');--> statement-breakpoint
CREATE TABLE "user_telegram" (
	"user_id" text PRIMARY KEY NOT NULL,
	"chat_id" text,
	"username" text,
	"link_token" text,
	"link_token_expires_at" timestamp with time zone,
	"linked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "click_milestone" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "health" "link_health" DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "health_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_telegram" ADD CONSTRAINT "user_telegram_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_telegram_link_token_idx" ON "user_telegram" USING btree ("link_token");--> statement-breakpoint
CREATE INDEX "links_health_checked_at_index" ON "links" USING btree ("health_checked_at");--> statement-breakpoint
-- Click milestones start from what each product already has, so a product with 600 clicks is not congratulated on 10, 50, 100 and 500 on deploy day.
UPDATE "links" l SET "click_milestone" = COALESCE((
  SELECT MAX(m) FROM unnest(ARRAY[10, 50, 100, 500, 1000, 5000, 10000]) AS m
  WHERE m <= (SELECT COUNT(*) FROM "link_clicks" c JOIN "short_links" s ON s."id" = c."short_link_id" WHERE s."link_id" = l."id" AND c."is_bot" = false)
), 0);--> statement-breakpoint
-- Reference data (also in scripts/seed.ts via SCHEDULES and NOTIFICATION_TEMPLATES); inserts never overwrite admin edits.
INSERT INTO "job_schedules" ("name", "cron", "tz", "enabled", "last_slot") VALUES
  ('links.milestones', '17 * * * *', 'Asia/Jakarta', true, now()),
  ('links.health', '41 * * * *', 'Asia/Jakarta', true, now())
ON CONFLICT ("name") DO NOTHING;--> statement-breakpoint
INSERT INTO "notification_templates" ("id", "key", "name", "title", "body", "action_label", "action_url", "icon", "level", "variables") VALUES
  ('notif-link_click_milestone', 'link_click_milestone', 'Klik link mencapai target', '{{title}} dapat {{count}} klik!', 'Produk ini lagi dilirik. Bagikan lagi di postingan berikutnya.', 'Lihat statistik', '{{linkUrl}}', 'i-lucide-party-popper', 'success',
    '[{"token":"title","label":"Produk","sample":"Serum Vitamin C"},{"token":"count","label":"Jumlah klik","sample":"100"},{"token":"linkUrl","label":"Tautan statistik","sample":"/app/links"}]'::jsonb),
  ('notif-link_broken', 'link_broken', 'Link produk mati', '{{title}} sepertinya sudah tidak tersedia', 'Tokonya menjawab produk tidak ditemukan. Ganti linknya supaya pembeli tidak kecewa.', 'Ganti link', '{{linkUrl}}', 'i-lucide-link-2-off', 'warning',
    '[{"token":"title","label":"Produk","sample":"Serum Vitamin C"},{"token":"linkUrl","label":"Tautan produk","sample":"/app/links"}]'::jsonb)
ON CONFLICT ("key") DO NOTHING;
