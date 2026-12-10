-- Admin → Integrasi: provider keys stored encrypted in app_settings (empty = the env variable of the same field, so the
-- previous release, which reads only the env, keeps working). Also in SETTINGS_CATALOG / seed.
INSERT INTO "app_settings" ("key", "value", "group", "type", "label", "is_secret")
VALUES
  ('credentials.google.clientId', '', 'credentials', 'string', 'Client ID', false),
  ('credentials.google.clientSecret', '', 'credentials', 'secret', 'Client secret', true),
  ('credentials.facebookLogin.appId', '', 'credentials', 'string', 'App ID', false),
  ('credentials.facebookLogin.appSecret', '', 'credentials', 'secret', 'App secret', true),
  ('credentials.turnstile.siteKey', '', 'credentials', 'string', 'Site key', false),
  ('credentials.turnstile.secretKey', '', 'credentials', 'secret', 'Secret key', true),
  ('credentials.meta.appId', '', 'credentials', 'string', 'App ID', false),
  ('credentials.meta.appSecret', '', 'credentials', 'secret', 'App secret', true),
  ('credentials.meta.webhookVerifyToken', '', 'credentials', 'secret', 'Token verifikasi webhook', true),
  ('credentials.instagram.appId', '', 'credentials', 'string', 'Instagram app ID', false),
  ('credentials.instagram.appSecret', '', 'credentials', 'secret', 'Instagram app secret', true),
  ('credentials.threads.appId', '', 'credentials', 'string', 'Threads app ID', false),
  ('credentials.threads.appSecret', '', 'credentials', 'secret', 'Threads app secret', true),
  ('credentials.tiktok.clientKey', '', 'credentials', 'string', 'Client key', false),
  ('credentials.tiktok.clientSecret', '', 'credentials', 'secret', 'Client secret', true),
  ('credentials.x.clientId', '', 'credentials', 'string', 'Client ID', false),
  ('credentials.x.clientSecret', '', 'credentials', 'secret', 'Client secret', true),
  ('credentials.youtube.clientId', '', 'credentials', 'string', 'Client ID', false),
  ('credentials.youtube.clientSecret', '', 'credentials', 'secret', 'Client secret', true),
  ('credentials.linkedin.clientId', '', 'credentials', 'string', 'Client ID', false),
  ('credentials.linkedin.clientSecret', '', 'credentials', 'secret', 'Client secret', true)
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
-- Menu: "Integrasi" under Sistem, right after "Pengaturan" (the seed carries the same row).
UPDATE "menus" SET "order" = "order" + 1 WHERE "parent_id" = 'menu-system' AND "order" >= 1
AND NOT EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-integrations');--> statement-breakpoint
INSERT INTO "menus" ("id", "parent_id", "label", "slug", "path", "icon", "permission_key", "order")
SELECT 'menu-integrations', 'menu-system', 'Integrasi', 'integrations', '/admin/integrations', 'i-lucide-key-round', 'settings.read', 1
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'menu-system')
ON CONFLICT ("id") DO NOTHING;
