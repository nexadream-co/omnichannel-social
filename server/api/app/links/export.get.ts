import { exportLinksCsv } from '../../../core/links/csv'

/** Link Produk as a spreadsheet (plan feature csvImportExport). */
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  const csv = await exportLinksCsv(ctx)
  setResponseHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setResponseHeader(event, 'content-disposition', `attachment; filename="link-produk-${new Date().toISOString().slice(0, 10)}.csv"`)
  setResponseHeader(event, 'cache-control', 'no-store')
  return csv
})
