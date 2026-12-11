CREATE TYPE "public"."blog_post_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TABLE "staff_api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"created_by_staff_id" text,
	"created_by_name" text,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"last_used_ip" text,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_api_keys_keyHash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "blog_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"meta_title" text,
	"meta_description" text,
	"order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "blog_post_tags" (
	"post_id" text NOT NULL,
	"tag_id" text NOT NULL,
	CONSTRAINT "blog_post_tags_post_id_tag_id_pk" PRIMARY KEY("post_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "blog_posts" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"excerpt" text,
	"content" text DEFAULT '' NOT NULL,
	"cover_image_url" text,
	"cover_image_alt" text,
	"category_id" text,
	"status" "blog_post_status" DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"auto_publish" boolean DEFAULT true NOT NULL,
	"auto_published_slot" timestamp with time zone,
	"author_name" text,
	"author_staff_id" text,
	"api_key_id" text,
	"meta_title" text,
	"meta_description" text,
	"focus_keyword" text,
	"canonical_url" text,
	"og_image_url" text,
	"noindex" boolean DEFAULT false NOT NULL,
	"reading_minutes" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_posts_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "blog_tags" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_tags_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "staff_api_keys" ADD CONSTRAINT "staff_api_keys_created_by_staff_id_staff_users_id_fk" FOREIGN KEY ("created_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_tags" ADD CONSTRAINT "blog_post_tags_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_tags" ADD CONSTRAINT "blog_post_tags_tag_id_blog_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."blog_tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_author_staff_id_staff_users_id_fk" FOREIGN KEY ("author_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_api_key_id_staff_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."staff_api_keys"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_api_keys_created_at_index" ON "staff_api_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "blog_categories_order_index" ON "blog_categories" USING btree ("order");--> statement-breakpoint
CREATE INDEX "blog_post_tags_tag_id_index" ON "blog_post_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "blog_posts_status_published_at_index" ON "blog_posts" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "blog_posts_status_auto_publish_created_at_index" ON "blog_posts" USING btree ("status","auto_publish","created_at");--> statement-breakpoint
CREATE INDEX "blog_posts_category_id_index" ON "blog_posts" USING btree ("category_id");--> statement-breakpoint
-- Reference data (also in scripts/seed.ts): blog and API key permissions, their menu entries and the daily
-- auto-publish schedule (08:00 WIB). Inserts never overwrite admin edits.
INSERT INTO "permissions" ("id", "key", "group", "description") VALUES
  (gen_random_uuid()::text, 'blog.read', 'blog', 'Lihat blog'),
  (gen_random_uuid()::text, 'blog.write', 'blog', 'Ubah blog'),
  (gen_random_uuid()::text, 'api-keys.read', 'api-keys', 'Lihat kunci api'),
  (gen_random_uuid()::text, 'api-keys.write', 'api-keys', 'Ubah kunci api')
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r.role_id, p.id
FROM (VALUES
  ('role-superadmin', 'blog.read'), ('role-superadmin', 'blog.write'), ('role-superadmin', 'api-keys.read'), ('role-superadmin', 'api-keys.write'),
  ('role-admin', 'blog.read'), ('role-admin', 'blog.write'), ('role-admin', 'api-keys.read'), ('role-admin', 'api-keys.write'),
  ('role-support', 'blog.read')
) AS r (role_id, key)
JOIN "permissions" p ON p.key = r.key
JOIN "roles" ON "roles"."id" = r.role_id
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "menus" ("id", "parent_id", "label", "slug", "path", "icon", "permission_key", "order")
SELECT 'menu-blog-group', 'menu-content', 'Blog', 'blog-group', NULL, 'i-lucide-newspaper', NULL, 7
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-content')
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "menus" ("id", "parent_id", "label", "slug", "path", "icon", "permission_key", "order")
SELECT v.id, 'menu-blog-group', v.label, v.slug, v.path, v.icon, 'blog.read', v.ord
FROM (VALUES
  ('menu-blog', 'Artikel', 'blog', '/admin/blog', 'i-lucide-file-pen-line', 0),
  ('menu-blog-categories', 'Kategori', 'blog-categories', '/admin/blog/categories', 'i-lucide-folder', 1),
  ('menu-blog-tags', 'Tag', 'blog-tags', '/admin/blog/tags', 'i-lucide-tags', 2)
) AS v (id, label, slug, path, icon, ord)
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-blog-group')
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "menus" ("id", "parent_id", "label", "slug", "path", "icon", "permission_key", "order")
SELECT 'menu-api-keys', 'menu-system', 'Kunci API', 'api-keys', '/admin/api-keys', 'i-lucide-key-square', 'api-keys.read', 4
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-system')
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- last_slot = now(): the first run waits for the next 08:00 WIB.
INSERT INTO "job_schedules" ("name", "cron", "tz", "enabled", "last_slot")
VALUES ('blog.autopublish', '0 8 * * *', 'Asia/Jakarta', true, now())
ON CONFLICT ("name") DO NOTHING;
