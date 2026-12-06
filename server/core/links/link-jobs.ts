import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { CLICK_MILESTONES, milestoneFor } from '../../../shared/utils/links'
import type { CoreContext } from '../context'
import type { Database } from '../db/client'
import { linkClicks, links, shortLinks, workspaces } from '../db/schema'
import type { JobHandler } from '../jobs/types'
import { safeFetch, SafeFetchError } from '../net/safe-fetch'
import { notifyWorkspaceOwners } from '../notifications'

type Ctx = CoreContext & { db: Database }

/**
 * links.milestones (hourly): "Serum Vitamin C dapat 100 klik!" in the bell when a product passes 10, 50, 100, 500,
 * 1000… human clicks. Only products clicked since the last run's window are counted, and `click_milestone` keeps the
 * highest one announced, so a doubled or overlapping run announces nothing twice (the dedupe key covers a race).
 */
export const linkMilestonesJob: JobHandler = async (_job, base) => {
  const ctx = base as Ctx
  // Two hours of clicks covers a missed tick; products clicked earlier have already been checked.
  const since = new Date(Date.now() - 2 * 60 * 60 * 1000)
  const rows = await ctx.db.select({
    id: links.id, workspaceId: links.workspaceId, title: links.title, milestone: links.clickMilestone,
    total: sql<number>`(select count(*)::int from ${linkClicks} c join ${shortLinks} s on s.id = c.short_link_id where s.link_id = ${links.id} and c.is_bot = false)`
  }).from(links)
    .innerJoin(workspaces, eq(workspaces.id, links.workspaceId))
    .where(and(
      eq(links.archived, false), eq(workspaces.status, 'active'), isNull(workspaces.deletedAt),
      sql`${links.clickMilestone} < ${CLICK_MILESTONES[CLICK_MILESTONES.length - 1]}`,
      sql`exists (select 1 from ${linkClicks} c join ${shortLinks} s on s.id = c.short_link_id where s.link_id = ${links.id} and c.clicked_at >= ${since} and c.is_bot = false)`
    ))
    .limit(500)
  let announced = 0
  for (const row of rows) {
    const reached = milestoneFor(row.total)
    if (reached <= row.milestone) continue
    // Claim the milestone first: a second run racing on the same product updates nothing and moves on.
    const claimed = await ctx.db.update(links).set({ clickMilestone: reached })
      .where(and(eq(links.id, row.id), lt(links.clickMilestone, reached))).returning({ id: links.id })
    if (!claimed.length) continue
    await notifyWorkspaceOwners(ctx, row.workspaceId, {
      templateKey: 'link_click_milestone',
      variables: { title: row.title ?? 'Produkmu', count: reached.toLocaleString('id-ID'), linkUrl: `/app/links/${row.id}` },
      dedupeKey: `link_click_milestone:${row.id}:${reached}`
    }, { includeEditors: true })
    announced++
  }
  ctx.log.info('links.milestones', { checked: rows.length, announced })
}

const BATCH = 30
const PARALLEL = 6
const RECHECK_MS = 24 * 60 * 60 * 1000

/**
 * links.health (hourly, a batch at a time): opens each product link at most once a day and marks it `broken` only
 * on a clear answer: the shop says 404 or 410. Page text is not read (shop pages carry "not found" strings in their
 * scripts), and bot walls, timeouts and 5xx are not proof, so they leave the status as it was. A product that turns
 * broken gets one bell notification. 30 links, 6 at a time with a 5 s timeout, stays well inside one tick.
 */
export const linkHealthJob: JobHandler = async (_job, base) => {
  const ctx = base as Ctx
  const due = new Date(Date.now() - RECHECK_MS)
  const batch = await ctx.db.select({ id: links.id, workspaceId: links.workspaceId, url: links.destinationUrl, title: links.title, health: links.health })
    .from(links).innerJoin(workspaces, eq(workspaces.id, links.workspaceId))
    .where(and(eq(links.archived, false), eq(workspaces.status, 'active'), isNull(workspaces.deletedAt), or(isNull(links.healthCheckedAt), lt(links.healthCheckedAt, due))))
    .orderBy(sql`${links.healthCheckedAt} asc nulls first`, asc(links.id))
    .limit(BATCH)
  let broken = 0
  const checkOne = async (link: typeof batch[number]) => {
    const verdict = await checkLink(link.url)
    // Claim the row for today whatever the answer, so an unreachable shop is not retried every hour.
    const next = verdict ?? link.health
    const updated = await ctx.db.update(links).set({ health: next, healthCheckedAt: new Date() })
      .where(and(eq(links.id, link.id), or(isNull(links.healthCheckedAt), lt(links.healthCheckedAt, due)))).returning({ id: links.id })
    if (!updated.length || next !== 'broken' || link.health === 'broken') return
    broken++
    await notifyWorkspaceOwners(ctx, link.workspaceId, {
      templateKey: 'link_broken',
      variables: { title: link.title ?? 'Produkmu', linkUrl: `/app/links/${link.id}` },
      dedupeKey: `link_broken:${link.id}:${new Date().toISOString().slice(0, 10)}`
    }, { includeEditors: true })
  }
  for (let i = 0; i < batch.length; i += PARALLEL) await Promise.all(batch.slice(i, i + PARALLEL).map(checkOne))
  ctx.log.info('links.health', { checked: batch.length, broken })
}

/** `ok`, `broken`, or null when the answer proves nothing (blocked, timeout, server error). */
export async function checkLink(url: string): Promise<'ok' | 'broken' | null> {
  try {
    await safeFetch(url, { maxBytes: 2 * 1024 * 1024, timeoutMs: 5_000 })
    return 'ok'
  } catch (error) {
    if (error instanceof SafeFetchError && error.reason === 'too_large') return 'ok' // it answered with a page
    if (error instanceof SafeFetchError && error.reason === 'http' && /^HTTP (404|410)$/.test(error.message)) return 'broken'
    return null
  }
}
