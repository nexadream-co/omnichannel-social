import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { toCsv } from '../../../shared/utils/csv'
import { MERCHANT_META } from '../../../shared/utils/links'
import { assertAbility, type WorkspaceContext } from '../context'
import { dmEvents, linkClicks, links, postTargets, shortLinks } from '../db/schema'
import { requireEntitlement } from '../entitlements'
import { shortUrl } from '../links/service'
import { resolveWindow } from './service'

/**
 * Statistik as a spreadsheet (plan feature `analyticsExport`). Same window and the same counting as the Statistik page
 * (human clicks only, whole local days, clamped to the plan's click history), in one of two shapes: one row per day
 * (every day of the window, zeros included) or one row per product link.
 */
export const ANALYTICS_EXPORT_KINDS = ['daily', 'products'] as const

export const analyticsExportSchema = z.object({
  days: z.coerce.number().int().refine(v => [7, 30, 90].includes(v)).default(30),
  kind: z.enum(ANALYTICS_EXPORT_KINDS).default('daily')
})

const SOURCE_HEADERS = ['Dari Postingan', 'Dari Etalase', 'Dari Balas Otomatis', 'Link langsung'] as const
export const DAILY_HEADERS = ['Tanggal', 'Klik', 'Pengunjung unik', ...SOURCE_HEADERS, 'DM terkirim', 'Postingan terbit'] as const
export const PRODUCT_HEADERS = ['Nama produk', 'Toko', 'Link pendek', 'Klik', 'Pengunjung unik', ...SOURCE_HEADERS] as const
const PRODUCT_MAX_ROWS = 5000
const SENT_STATUSES = ['dm_sent', 'replied'] as const

const bySource = (source: 'post' | 'bio' | 'dm' | 'vault') => sql<number>`count(*) filter (where ${shortLinks.source} = ${source})::int`

/** The window's local days, oldest first, as YYYY-MM-DD. */
export function windowDays(today: string, days: number): string[] {
  const end = Date.parse(`${today}T00:00:00Z`)
  return Array.from({ length: days }, (_, i) => new Date(end - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10))
}

export async function exportAnalyticsCsv(ctx: WorkspaceContext, query: z.infer<typeof analyticsExportSchema>): Promise<{ csv: string, filename: string }> {
  assertAbility(ctx, 'analytics.read')
  await requireEntitlement(ctx, 'analyticsExport')
  const window = await resolveWindow(ctx, query.days)
  const human = and(eq(linkClicks.workspaceId, ctx.workspaceId), eq(linkClicks.isBot, false), gte(linkClicks.clickedAt, window.from), lt(linkClicks.clickedAt, window.to))
  const counts = {
    clicks: sql<number>`count(*)::int`,
    uniques: sql<number>`count(*) filter (where ${linkClicks.isUniqueDay})::int`,
    post: bySource('post'), bio: bySource('bio'), dm: bySource('dm'), vault: bySource('vault')
  }
  const filename = `statistik-${query.kind === 'daily' ? 'harian' : 'produk'}-${window.days}hari-${window.today}.csv`

  if (query.kind === 'products') {
    const rows = await ctx.db.select({ linkId: links.id, title: links.title, merchant: links.merchant, ...counts })
      .from(linkClicks).innerJoin(shortLinks, eq(shortLinks.id, linkClicks.shortLinkId)).innerJoin(links, eq(links.id, shortLinks.linkId))
      .where(human).groupBy(links.id).orderBy(desc(sql`count(*)`)).limit(PRODUCT_MAX_ROWS)
    const ids = rows.map(r => r.linkId)
    const vault = ids.length
      ? await ctx.db.select({ linkId: shortLinks.linkId, slug: shortLinks.slug }).from(shortLinks).where(and(inArray(shortLinks.linkId, ids), eq(shortLinks.source, 'vault')))
      : []
    const slugOf = new Map(vault.map(v => [v.linkId, v.slug]))
    return {
      filename,
      csv: toCsv([
        [...PRODUCT_HEADERS],
        ...rows.map((r) => {
          const slug = slugOf.get(r.linkId)
          return [r.title, MERCHANT_META[r.merchant]?.label ?? r.merchant, slug ? shortUrl(slug) : '', r.clicks, r.uniques, r.post, r.bio, r.dm, r.vault]
        })
      ])
    }
  }

  const localDay = (column: typeof linkClicks.clickedAt | typeof dmEvents.createdAt | typeof postTargets.publishedAt) => sql<string>`to_char(${column} at time zone ${window.tz}, 'YYYY-MM-DD')`
  const [clicks, sent, published] = await Promise.all([
    ctx.db.select({ day: localDay(linkClicks.clickedAt), ...counts }).from(linkClicks).innerJoin(shortLinks, eq(shortLinks.id, linkClicks.shortLinkId)).where(human).groupBy(sql`1`),
    ctx.db.select({ day: localDay(dmEvents.createdAt), n: sql<number>`count(*)::int` }).from(dmEvents)
      .where(and(eq(dmEvents.workspaceId, ctx.workspaceId), inArray(dmEvents.status, [...SENT_STATUSES]), gte(dmEvents.createdAt, window.from), lt(dmEvents.createdAt, window.to))).groupBy(sql`1`),
    ctx.db.select({ day: localDay(postTargets.publishedAt), n: sql<number>`count(*)::int` }).from(postTargets)
      .where(and(eq(postTargets.workspaceId, ctx.workspaceId), eq(postTargets.status, 'published'), isNull(postTargets.removedAt), gte(postTargets.publishedAt, window.from), lt(postTargets.publishedAt, window.to))).groupBy(sql`1`)
  ])
  const clicksOf = new Map(clicks.map(r => [r.day, r]))
  const sentOf = new Map(sent.map(r => [r.day, r.n]))
  const publishedOf = new Map(published.map(r => [r.day, r.n]))
  return {
    filename,
    csv: toCsv([
      [...DAILY_HEADERS],
      ...windowDays(window.today, window.days).map((day) => {
        const c = clicksOf.get(day)
        return [day, c?.clicks ?? 0, c?.uniques ?? 0, c?.post ?? 0, c?.bio ?? 0, c?.dm ?? 0, c?.vault ?? 0, sentOf.get(day) ?? 0, publishedOf.get(day) ?? 0]
      })
    ])
  }
}
