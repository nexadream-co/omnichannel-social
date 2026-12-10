-- Menu: "Cron job" under Sistem, right after "Antrean pekerjaan" (the seed carries the same row).
UPDATE "menus" SET "order" = "order" + 1 WHERE "parent_id" = 'menu-system' AND "order" >= 3
AND NOT EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-cron');--> statement-breakpoint
INSERT INTO "menus" ("id", "parent_id", "label", "slug", "path", "icon", "permission_key", "order")
SELECT 'menu-cron', 'menu-system', 'Cron job', 'cron', '/admin/system/cron', 'i-lucide-alarm-clock', 'settings.read', 3
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-system')
ON CONFLICT ("id") DO NOTHING;
