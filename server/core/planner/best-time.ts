import { and, eq, gte, isNotNull, isNull } from 'drizzle-orm'
import { pickBestTime, type BestTime } from '../../../shared/utils/best-time'
import { viewsOf } from '../../../shared/utils/analytics'
import { assertAbility, type WorkspaceContext } from '../context'
import type { Database } from '../db/client'
import { postTargets, workspaces } from '../db/schema'
import { latestInsights } from '../engagement-jobs'

const LOOKBACK_DAYS = 90
const MIN_AGE_MS = 24 * 60 * 60 * 1000

/** GET /api/app/planner/best-time: the creator's own best posting window, or null while there is too little data. */
export async function bestPostingTime(ctx: WorkspaceContext): Promise<{ bestTime: BestTime | null }> {
  assertAbility(ctx, 'posts.read')
  const [ws] = await ctx.db.select({ timezone: workspaces.timezone }).from(workspaces).where(eq(workspaces.id, ctx.workspaceId))
  const tz = ws?.timezone ?? 'Asia/Jakarta'
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000)
  const rows = await ctx.db.select({ id: postTargets.id, publishedAt: postTargets.publishedAt }).from(postTargets)
    .where(and(eq(postTargets.workspaceId, ctx.workspaceId), eq(postTargets.status, 'published'), isNull(postTargets.removedAt), isNotNull(postTargets.publishedAt), gte(postTargets.publishedAt, since)))
    .limit(1000)
  // A post younger than a day is still collecting views; judging it now would favour older windows.
  const settled = rows.filter(row => row.publishedAt && Date.now() - row.publishedAt.getTime() >= MIN_AGE_MS)
  const insights = await latestInsights(ctx.db as Database, settled.map(row => row.id))
  const hourOf = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: tz })
  const measured = settled.flatMap((row) => {
    const views = viewsOf(insights.get(row.id)?.metrics)
    return views === null ? [] : [{ hour: Number(hourOf.format(row.publishedAt!)), views }]
  })
  return { bestTime: pickBestTime(measured) }
}
