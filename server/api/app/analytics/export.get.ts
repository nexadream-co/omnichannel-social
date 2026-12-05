import { analyticsExportSchema, exportAnalyticsCsv } from '../../../core/analytics/export'

/** Statistik as a spreadsheet (plan feature analyticsExport). */
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  const { csv, filename } = await exportAnalyticsCsv(ctx, validatedQuery(event, analyticsExportSchema))
  setResponseHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setResponseHeader(event, 'content-disposition', `attachment; filename="${filename}"`)
  setResponseHeader(event, 'cache-control', 'no-store')
  return csv
})
