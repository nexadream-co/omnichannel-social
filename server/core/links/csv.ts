import { and, count, desc, eq, gte, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { parseCsv, toCsv } from '../../../shared/utils/csv'
import { MERCHANT_META } from '../../../shared/utils/links'
import { assertAbility, type WorkspaceContext } from '../context'
import { linkClicks, links, shortLinks } from '../db/schema'
import { requireEntitlement } from '../entitlements'
import { appError } from '../errors'
import { parsePrice } from '../net/unfurl'
import { assertRateLimit } from '../rate-limit'
import { assertDestinationAllowed, createLink, linkSchema, shortUrl } from './service'

/**
 * Link Produk ⇄ spreadsheet (plan feature `csvImportExport`). Export: every product link with its short link and
 * 7-day clicks. Import: one product per row; columns are found by their header in Bahasa or English, in any order,
 * and a file without a header is read as link, name, price, tags. Rows already in the vault (same link) are skipped.
 */
export const LINK_CSV_MAX_ROWS = 500
const EXPORT_MAX_ROWS = 5000

export const LINK_CSV_HEADERS = ['Nama produk', 'Link produk', 'Link pendek', 'Toko', 'Harga', 'Tag', 'Klik 7 hari', 'Diarsipkan', 'Dibuat'] as const

export const linkImportSchema = z.object({
  csv: z.string().min(1, 'File CSV kosong.').max(1_000_000, 'File CSV terlalu besar (maks 1 MB).'),
  showInBio: z.boolean().default(false)
})

export interface LinkImportResult {
  created: number
  duplicates: number
  skipped: { row: number, reason: string }[]
  jobIds: string[]
}

type Column = 'url' | 'title' | 'price' | 'tags'
const ALIASES: Record<Column, string[]> = {
  url: ['link produk', 'link', 'url', 'link afiliasi', 'tautan', 'destination', 'destination url', 'product url', 'link asli'],
  title: ['nama produk', 'nama', 'judul', 'produk', 'title', 'name', 'product', 'product name'],
  price: ['harga', 'harga rp', 'price', 'harga idr'],
  tags: ['tag', 'tags', 'label', 'kategori']
}
const normalizeHeader = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

function mapColumns(header: string[]): Partial<Record<Column, number>> | null {
  const names = header.map(normalizeHeader)
  const map: Partial<Record<Column, number>> = {}
  for (const column of Object.keys(ALIASES) as Column[]) {
    const index = names.findIndex(name => ALIASES[column].includes(name))
    if (index >= 0) map[column] = index
  }
  return map.url === undefined ? null : map
}

const parseTags = (value: string | undefined) => [...new Set((value ?? '').split(/[|,;#]/).map(tag => tag.trim().slice(0, 30)).filter(Boolean))].slice(0, 10)

export async function exportLinksCsv(ctx: WorkspaceContext): Promise<string> {
  assertAbility(ctx, 'links.manage')
  await requireEntitlement(ctx, 'csvImportExport')
  const rows = await ctx.db.select().from(links).where(eq(links.workspaceId, ctx.workspaceId)).orderBy(desc(links.createdAt)).limit(EXPORT_MAX_ROWS)
  const ids = rows.map(row => row.id)
  const [shorts, clicks] = ids.length
    ? await Promise.all([
        ctx.db.select({ linkId: shortLinks.linkId, slug: shortLinks.slug }).from(shortLinks).where(and(inArray(shortLinks.linkId, ids), eq(shortLinks.source, 'vault'))),
        ctx.db.select({ linkId: shortLinks.linkId, n: count() }).from(linkClicks).innerJoin(shortLinks, eq(shortLinks.id, linkClicks.shortLinkId))
          .where(and(eq(linkClicks.workspaceId, ctx.workspaceId), inArray(shortLinks.linkId, ids), eq(linkClicks.isBot, false), gte(linkClicks.clickedAt, new Date(Date.now() - 7 * 86_400_000))))
          .groupBy(shortLinks.linkId)
      ])
    : [[], []]
  const slugOf = new Map(shorts.map(s => [s.linkId, s.slug]))
  const clicksOf = new Map(clicks.map(c => [c.linkId, c.n]))
  return toCsv([
    [...LINK_CSV_HEADERS],
    ...rows.map((row) => {
      const slug = slugOf.get(row.id)
      return [
        row.title, row.destinationUrl, slug ? shortUrl(slug) : '', MERCHANT_META[row.merchant]?.label ?? row.merchant,
        row.priceIdr, row.tags.join(', '), clicksOf.get(row.id) ?? 0, row.archived ? 'Ya' : 'Tidak', row.createdAt.toISOString().slice(0, 10)
      ]
    })
  ])
}

export async function importLinksCsv(ctx: WorkspaceContext, input: z.infer<typeof linkImportSchema>): Promise<LinkImportResult> {
  assertAbility(ctx, 'links.manage')
  await requireEntitlement(ctx, 'csvImportExport')
  const table = parseCsv(input.csv)
  if (!table.length) throw appError(400, 'File CSV kosong.', 'VALIDATION_FAILED')
  const header = mapColumns(table[0]!)
  const columns = header ?? { url: 0, title: 1, price: 2, tags: 3 }
  const body = header ? table.slice(1) : table
  if (!header && !/^https?:\/\//i.test(table[0]![0] ?? '')) {
    throw appError(400, 'Kolom "Link produk" tidak ditemukan. Pakai contoh CSV, atau beri judul kolom "Link produk" di baris pertama.', 'VALIDATION_FAILED')
  }
  if (!body.length) throw appError(400, 'Belum ada produk di file ini. Isi satu produk per baris di bawah judul kolom.', 'VALIDATION_FAILED')
  if (body.length > LINK_CSV_MAX_ROWS) throw appError(400, `Maksimal ${LINK_CSV_MAX_ROWS} produk sekali impor. Bagi file-nya jadi beberapa bagian.`, 'VALIDATION_FAILED')
  await assertRateLimit('link:import', ctx.workspaceId, 10, 3_600_000, ctx.db)

  const existing = new Set((await ctx.db.select({ url: links.destinationUrl }).from(links).where(eq(links.workspaceId, ctx.workspaceId))).map(row => row.url))
  const result: LinkImportResult = { created: 0, duplicates: 0, skipped: [], jobIds: [] }
  const firstRow = header ? 2 : 1
  for (const [index, cells] of body.entries()) {
    const rowNumber = firstRow + index
    const url = (cells[columns.url!] ?? '').trim()
    if (existing.has(url)) {
      result.duplicates++
      continue
    }
    const parsed = linkSchema.safeParse({
      destinationUrl: url,
      title: columns.title !== undefined ? (cells[columns.title] || null) : null,
      priceIdr: columns.price !== undefined ? parsePrice(cells[columns.price]) : null,
      tags: columns.tags !== undefined ? parseTags(cells[columns.tags]) : [],
      showInBio: input.showInBio
    })
    if (!parsed.success) {
      result.skipped.push({ row: rowNumber, reason: url ? 'Link harus diawali https:// dan nama maksimal 200 karakter.' : 'Link produk kosong.' })
      continue
    }
    try {
      await assertDestinationAllowed(ctx, parsed.data.destinationUrl)
      const created = await createLink(ctx, parsed.data, { bulk: true })
      existing.add(url)
      result.created++
      if (created.jobId) result.jobIds.push(created.jobId)
    } catch (error) {
      const message = (error as { statusMessage?: string }).statusMessage
      if ((error as { statusCode?: number }).statusCode && message) result.skipped.push({ row: rowNumber, reason: message })
      else throw error
    }
  }
  return result
}
