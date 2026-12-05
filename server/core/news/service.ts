import { and, asc, desc, gte, lt, max, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CoreContext, WorkspaceContext } from '../context'
import type { Database } from '../db/client'
import { newsItems } from '../db/schema'
import { enqueue } from '../jobs/enqueue'
import { kick } from '../jobs/runner'
import type { JobHandler } from '../jobs/types'
import { newsSource, type NewsRegion } from '../services/news'
import { consumeRateLimit } from '../rate-limit'
import { getSettingBool } from '../settings'

/** "Lagi rame" (ARCHITECTURE §8.9): headlines every hour, kept 14 days, free on every plan, rule-based. */
export const NEWS_REGIONS = ['id', 'world'] as const satisfies readonly NewsRegion[]
export const NEWS_RANGES = ['today', 'week'] as const
const KEEP_DAYS = 14
const SHOWN = 8
/** A read within this long after the last one is a doubled tick: it refreshes rank but doesn't count as another hour. */
const SAME_HOUR_MS = 30 * 60_000
/** Still in the top list: seen in the last two hourly reads. */
const CURRENT_MS = 2 * 60 * 60_000
/** Older than this, a Beranda visit asks for a fresh read itself (a host without the per-minute tick still gets news). */
const STALE_MS = 75 * 60_000

export const newsQuerySchema = z.object({
  region: z.enum(NEWS_REGIONS).default('id'),
  range: z.enum(NEWS_RANGES).default('today')
})

export interface NewsItemView { id: string, title: string, source: string | null, url: string, publishedAt: string | null, firstSeenAt: string, hot: boolean }

/**
 * Reads each region's top list and merges it in; one region failing doesn't stop the other. Returns the headlines
 * stored per region (null = that region failed, or the card is off). Used by news.refresh and `npm run content:sync`.
 */
export async function refreshNews(ctx: CoreContext): Promise<Record<NewsRegion, number | null>> {
  const result: Record<NewsRegion, number | null> = { id: null, world: null }
  if (!await getSettingBool('app.news.enabled', ctx.db)) {
    ctx.log.info('news.refresh.off')
    return result
  }
  const source = newsSource()
  for (const region of NEWS_REGIONS) {
    try {
      const headlines = await source.topHeadlines(region)
      await storeHeadlines(ctx, region, headlines)
      result[region] = headlines.length
      ctx.log.info('news.refresh', { region, count: headlines.length, source: source.name })
    } catch (error) {
      ctx.log.warn('news.refresh.failed', { region, error: (error as Error).message })
    }
  }
  await ctx.db.delete(newsItems).where(lt(newsItems.lastSeenAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)))
  return result
}

/** news.refresh, hourly (job schedule). */
export const newsRefreshJob: JobHandler = async (_job, ctx) => {
  await refreshNews(ctx)
}

export async function storeHeadlines(ctx: Pick<CoreContext, 'db'>, region: NewsRegion, headlines: Awaited<ReturnType<ReturnType<typeof newsSource>['topHeadlines']>>, now = new Date()) {
  if (!headlines.length) return
  const sameHour = new Date(now.getTime() - SAME_HOUR_MS)
  // One statement per read; a doubled or overlapping tick only refreshes the rank.
  await ctx.db.insert(newsItems).values(headlines.map(h => ({
    region, externalId: h.externalId, title: h.title, source: h.source, url: h.url, publishedAt: h.publishedAt,
    firstSeenAt: now, lastSeenAt: now, seenCount: 1, lastRank: h.rank, bestRank: h.rank
  }))).onConflictDoUpdate({
    target: [newsItems.region, newsItems.externalId],
    set: {
      title: sql`excluded.title`,
      source: sql`excluded.source`,
      url: sql`excluded.url`,
      seenCount: sql`${newsItems.seenCount} + (CASE WHEN ${newsItems.lastSeenAt} < ${sameHour.toISOString()} THEN 1 ELSE 0 END)`,
      lastSeenAt: sql`excluded.last_seen_at`,
      lastRank: sql`excluded.last_rank`,
      bestRank: sql`least(${newsItems.bestRank}, excluded.best_rank)`
    }
  })
}

/**
 * Hari ini: stories first seen in the 24 h before the last read, those still in the top list first, by their current
 * rank. Minggu ini: the 7 days before the last read, by how many hours they stayed in the top list, then their best
 * rank. The window ends at the region's last read, not at "now", so a feed that stalled still shows its last headlines
 * instead of an empty card; when that read is older than STALE_MS the visit queues a news.refresh and kicks it after
 * the response (one live job at a time, through the singleton key).
 */
export async function listNews(ctx: WorkspaceContext, query: z.infer<typeof newsQuerySchema>, now = new Date()): Promise<{ enabled: boolean, items: NewsItemView[] }> {
  if (!await getSettingBool('app.news.enabled', ctx.db)) return { enabled: false, items: [] }
  const [latest] = await ctx.db.select({ at: max(newsItems.lastSeenAt) }).from(newsItems).where(sql`${newsItems.region} = ${query.region}`)
  const lastRead = latest?.at ? new Date(latest.at) : null
  if (!lastRead || now.getTime() - lastRead.getTime() > STALE_MS) await requestRefresh(ctx, now)
  if (!lastRead) return { enabled: true, items: [] }
  const anchor = lastRead.getTime() < now.getTime() ? lastRead : now
  const current = new Date(anchor.getTime() - CURRENT_MS)
  const since = new Date(anchor.getTime() - (query.range === 'today' ? 1 : 7) * 86_400_000)
  const isCurrent = sql<boolean>`${newsItems.lastSeenAt} >= ${current.toISOString()}`
  const rows = await ctx.db.select({
    id: newsItems.id, title: newsItems.title, source: newsItems.source, url: newsItems.url,
    publishedAt: newsItems.publishedAt, firstSeenAt: newsItems.firstSeenAt, hot: isCurrent
  }).from(newsItems)
    .where(and(sql`${newsItems.region} = ${query.region}`, gte(newsItems.firstSeenAt, since)))
    .orderBy(...(query.range === 'today'
      ? [desc(isCurrent), asc(newsItems.lastRank), desc(newsItems.lastSeenAt)]
      : [desc(newsItems.seenCount), asc(newsItems.bestRank), desc(newsItems.firstSeenAt)]))
    .limit(SHOWN)
  return {
    enabled: true,
    items: rows.map(r => ({ ...r, hot: Boolean(r.hot && now.getTime() - anchor.getTime() <= CURRENT_MS), publishedAt: r.publishedAt?.toISOString() ?? null, firstSeenAt: r.firstSeenAt.toISOString() }))
  }
}

/**
 * Queues a news.refresh and runs it after the response: at most one per 15 minutes across all visitors (so a blocked
 * feed isn't hammered), and never next to a live one (singleton key).
 */
async function requestRefresh(ctx: CoreContext, now: Date) {
  try {
    if (!(await consumeRateLimit('news.refresh:visit', 1, 15 * 60_000, ctx.db, now)).allowed) return
    const jobId = await enqueue(ctx.db, 'news.refresh', {}, { singletonKey: 'news.refresh:visit' })
    if (jobId) ctx.defer(kick(ctx as CoreContext & { db: Database }, [jobId]))
  } catch (error) {
    ctx.log.warn('news.refresh.request_failed', { error: (error as Error).message })
  }
}
