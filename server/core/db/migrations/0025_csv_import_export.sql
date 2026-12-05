-- Plan feature csvImportExport (Link Produk ⇄ spreadsheet): on for Kreator and Pro, off elsewhere. Data only; a plan
-- edited in /admin/plans that already carries the key keeps its value.
UPDATE "plans" SET "features" = "features" || jsonb_build_object('csvImportExport', "id" IN ('plan-kreator', 'plan-pro'))
WHERE NOT ("features" ? 'csvImportExport');
