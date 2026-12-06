import { and, count, desc, eq, gte, ilike, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { CONNECTION_EVENT_KINDS, type ConnectionEventKind } from '../../../shared/channels/connection-events'
import { PLATFORMS, type Platform } from '../../../shared/channels/types'
import { getAdapter } from '../channels/registry'
import { assertPermission, type StaffContext } from '../context'
import { socialAccountEvents, socialAccounts, workspaces } from '../db/schema'
import { rangeStart } from './range'

const EXPIRING_DAYS = 7

export const connectionsOverviewQuery = z.object({
  range: z.enum(['today', '7d', '30d']).default('7d')
})

type Counts = Record<ConnectionEventKind, number>
const zeroCounts = () => Object.fromEntries(CONNECTION_EVENT_KINDS.map(kind => [kind, 0])) as Counts

/**
 * Connection tracking for /admin/social-connections: per platform, what is connected now (from social_accounts) and
 * what changed in the range (from social_account_events), plus why connects fail and why accounts drop off
 * (needs reconnecting, revoked on the platform, or disconnected by the creator).
 */
export async function connectionsOverview(ctx: StaffContext, query: z.infer<typeof connectionsOverviewQuery>) {
  assertPermission(ctx, 'channels.read')
  const since = rangeStart(query.range)!
  const [current, changes, reasons] = await Promise.all([
    ctx.db.select({
      platform: socialAccounts.platform,
      active: sql<number>`count(*) filter (where ${socialAccounts.status} = 'active')::int`,
      needsReauth: sql<number>`count(*) filter (where ${socialAccounts.status} = 'needs_reauth')::int`,
      disabled: sql<number>`count(*) filter (where ${socialAccounts.status} = 'disabled')::int`,
      expiringSoon: sql<number>`count(*) filter (where ${socialAccounts.status} = 'active' and ${socialAccounts.tokenExpiresAt} < now() + make_interval(days => ${EXPIRING_DAYS}))::int`,
      workspaces: sql<number>`count(distinct ${socialAccounts.workspaceId}) filter (where ${socialAccounts.status} = 'active')::int`
    }).from(socialAccounts).where(sql`${socialAccounts.status} <> 'revoked'`).groupBy(socialAccounts.platform),
    ctx.db.select({ platform: socialAccountEvents.platform, kind: socialAccountEvents.kind, n: count() })
      .from(socialAccountEvents).where(gte(socialAccountEvents.createdAt, since))
      .groupBy(socialAccountEvents.platform, socialAccountEvents.kind),
    ctx.db.select({ kind: socialAccountEvents.kind, reason: socialAccountEvents.reason, n: count() })
      .from(socialAccountEvents)
      .where(and(gte(socialAccountEvents.createdAt, since), sql`${socialAccountEvents.kind} in ('connect_failed', 'needs_reauth', 'revoked_by_platform', 'disconnected')`))
      .groupBy(socialAccountEvents.kind, socialAccountEvents.reason).orderBy(desc(count()))
  ])
  const platforms = PLATFORMS.map((platform: Platform) => {
    const now = current.find(c => c.platform === platform)
    const counts = zeroCounts()
    for (const change of changes.filter(c => c.platform === platform)) counts[change.kind] = change.n
    return {
      platform,
      available: Boolean(getAdapter(platform)?.isConfigured()),
      active: now?.active ?? 0,
      needsReauth: now?.needsReauth ?? 0,
      disabled: now?.disabled ?? 0,
      expiringSoon: now?.expiringSoon ?? 0,
      workspaces: now?.workspaces ?? 0,
      changes: counts,
      successRate: successRate(counts)
    }
  })
  const totals = zeroCounts()
  for (const change of changes) totals[change.kind] += change.n
  return {
    range: query.range,
    expiringDays: EXPIRING_DAYS,
    platforms,
    totals: {
      active: platforms.reduce((sum, p) => sum + p.active, 0),
      needsReauth: platforms.reduce((sum, p) => sum + p.needsReauth, 0),
      expiringSoon: platforms.reduce((sum, p) => sum + p.expiringSoon, 0),
      changes: totals,
      successRate: successRate(totals)
    },
    reasons: reasons.map(r => ({ kind: r.kind, reason: r.reason, n: r.n }))
  }
}

/** Share of connect attempts that worked, 0–100, or null with no attempts. */
function successRate(counts: Counts): number | null {
  const ok = counts.connected + counts.reconnected
  const attempts = ok + counts.connect_failed
  return attempts ? Math.round((ok / attempts) * 100) : null
}

export const connectionEventsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(100).default(''),
  platform: z.enum(['all', ...PLATFORMS]).default('all'),
  kind: z.enum(['all', ...CONNECTION_EVENT_KINDS]).default('all'),
  range: z.enum(['today', '7d', '30d', 'all']).default('7d'),
  socialAccountId: z.string().max(64).default('')
})

/** The connection history, newest first, across every workspace (or one account's, from the health page). */
export async function listConnectionEvents(ctx: StaffContext, query: z.infer<typeof connectionEventsQuery>) {
  assertPermission(ctx, 'channels.read')
  const since = rangeStart(query.range)
  const where = and(
    since ? gte(socialAccountEvents.createdAt, since) : undefined,
    query.platform !== 'all' ? eq(socialAccountEvents.platform, query.platform) : undefined,
    query.kind !== 'all' ? eq(socialAccountEvents.kind, query.kind) : undefined,
    query.socialAccountId ? eq(socialAccountEvents.socialAccountId, query.socialAccountId) : undefined,
    query.search ? or(ilike(socialAccountEvents.username, `%${query.search}%`), ilike(workspaces.name, `%${query.search}%`)) : undefined
  )
  const [items, [total]] = await Promise.all([
    ctx.db.select({
      id: socialAccountEvents.id, workspaceId: socialAccountEvents.workspaceId, workspaceName: workspaces.name,
      socialAccountId: socialAccountEvents.socialAccountId, platform: socialAccountEvents.platform, username: socialAccountEvents.username,
      kind: socialAccountEvents.kind, actor: socialAccountEvents.actor, reason: socialAccountEvents.reason, createdAt: socialAccountEvents.createdAt,
      accountStatus: socialAccounts.status
    }).from(socialAccountEvents)
      .innerJoin(workspaces, eq(workspaces.id, socialAccountEvents.workspaceId))
      .leftJoin(socialAccounts, eq(socialAccounts.id, socialAccountEvents.socialAccountId))
      .where(where).orderBy(desc(socialAccountEvents.createdAt), desc(socialAccountEvents.id))
      .limit(query.limit).offset((query.page - 1) * query.limit),
    ctx.db.select({ n: count() }).from(socialAccountEvents).innerJoin(workspaces, eq(workspaces.id, socialAccountEvents.workspaceId)).where(where)
  ])
  const n = total?.n ?? 0
  return { items, meta: { page: query.page, limit: query.limit, total: n, pageCount: Math.max(1, Math.ceil(n / query.limit)) } }
}
