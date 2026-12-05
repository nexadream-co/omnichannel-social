import type { Database } from '../../../core/db/client'
import { kick } from '../../../core/jobs'
import { importLinksCsv, linkImportSchema } from '../../../core/links/csv'

/** Product links from a spreadsheet (plan feature csvImportExport); photo and price autofill runs after the answer. */
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  const result = await importLinksCsv(ctx, await readValidatedJson(event, linkImportSchema))
  if (result.jobIds.length) ctx.defer(kick({ ...ctx, db: ctx.db as Database }, result.jobIds))
  return { created: result.created, duplicates: result.duplicates, skipped: result.skipped }
})
