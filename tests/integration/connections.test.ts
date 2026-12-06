import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { connectionEventsQuery, connectionsOverview, connectionsOverviewQuery, listConnectionEvents } from '../../server/core/admin/connections'
import { resetFakeChannels } from '../../server/core/channels/fake'
import { systemContext, type StaffContext, type WorkspaceContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { dataDeletionRequests, plans, socialAccountEvents, subscriptions, users } from '../../server/core/db/schema'
import { resetEnvCache } from '../../server/core/env'
import { dataDeletionJob } from '../../server/core/meta-callbacks'
import { provisionWorkspace } from '../../server/core/registration'
import { connectAccounts, disconnectSocialAccount, handleConnectCallback, markNeedsReauth, startConnect } from '../../server/core/social-accounts'
import { selectActiveAccounts } from '../../server/core/subscriptions'
import { SEED_PLANS } from '../../shared/utils/plans'
import { testContext, truncate } from './helpers'

async function owner(email: string, planId = 'plan-gratis'): Promise<WorkspaceContext & { emailVerified: boolean }> {
  const base = testContext()
  const [user] = await getDb().insert(users).values({ name: 'O', email, emailVerified: true }).returning({ id: users.id })
  const { workspaceId } = await provisionWorkspace(base, user!.id, { name: `W ${email}`, email })
  await getDb().update(subscriptions).set({ planId }).where(eq(subscriptions.workspaceId, workspaceId))
  return { ...base, workspaceId, userId: user!.id, role: 'owner', impersonatorId: null, emailVerified: true }
}
const account = (externalId: string) => ({ externalId, username: `u${externalId}`, avatarUrl: null, accessToken: `tok-${externalId}`, refreshToken: null, tokenExpiresAt: new Date(Date.now() + 86_400_000), scopes: [], meta: {} })
const staff = (permissions = ['channels.read']): StaffContext => ({ ...testContext(), staffUserId: 's', staffName: 'S', permissions: new Set(permissions), isSuperAdmin: false, impersonatorId: null })
const events = () => getDb().select().from(socialAccountEvents).orderBy(asc(socialAccountEvents.createdAt), asc(socialAccountEvents.id))
const kinds = async () => (await events()).map(e => e.reason ? `${e.kind}:${e.reason}` : e.kind)

beforeAll(async () => {
  process.env.ADAPTER_MODE = 'fake'
  resetEnvCache()
  for (const plan of SEED_PLANS) await getDb().insert(plans).values({ id: `plan-${plan.slug}`, ...plan }).onConflictDoNothing()
})
beforeEach(async () => {
  resetFakeChannels()
  await truncate('social_account_events', 'data_deletion_requests', 'channel_connect_sessions', 'social_accounts', 'trial_claims', 'subscription_events', 'subscriptions', 'workspace_members', 'workspaces', 'users', 'audit_logs', 'rate_limit_buckets')
})
afterAll(closeDb)

describe('connection history', () => {
  it('logs connects, reconnects and every kind of failed connect', async () => {
    const ctx = await owner('a@x.id') // Gratis: 2 accounts
    const { url, cookie } = await startConnect(ctx, 'instagram')
    const state = new URL(url).searchParams.get('state')!
    await expect(handleConnectCallback(ctx, 'instagram', { code: 'fake-instagram', state }, 'instagram.other')).rejects.toBeTruthy()
    await expect(handleConnectCallback(ctx, 'instagram', { error: 'access_denied' }, cookie)).rejects.toBeTruthy()
    await handleConnectCallback(ctx, 'instagram', { code: 'fake-instagram', state }, cookie)
    await connectAccounts(ctx, 'threads', [account('2')])
    await connectAccounts(ctx, 'threads', [account('2')])
    await expect(handleConnectCallback(ctx, 'x', { code: 'fake-x', state: 's' }, 'x.s')).rejects.toMatchObject({ statusCode: 402 })
    const other = await owner('b@x.id')
    await expect(handleConnectCallback(other, 'threads', { code: 'fake-threads', state: 's' }, 'threads.s')).resolves.toBeTruthy()
    await expect(handleConnectCallback(ctx, 'threads', { code: 'fake-threads', state: 's' }, 'threads.s')).rejects.toMatchObject({ statusCode: 409 })
    expect(await kinds()).toEqual([
      'connect_failed:state', 'connect_failed:cancelled', 'connected', 'connected', 'reconnected', 'connect_failed:plan_limit', 'connected', 'connect_failed:already_connected'
    ])
    const [first] = await events()
    expect(first).toMatchObject({ workspaceId: ctx.workspaceId, socialAccountId: null, platform: 'instagram', actor: 'creator' })
  })

  it('logs a lost connection once, a disconnect, and plan pauses', async () => {
    const ctx = await owner('c@x.id', 'plan-kreator')
    const { connected } = await connectAccounts(ctx, 'instagram', [account('1'), account('2'), account('3')])
    await markNeedsReauth(getDb(), connected[0]!, 'publish')
    await markNeedsReauth(getDb(), connected[0]!, 'token_refresh') // already needs_reauth: no second row
    await disconnectSocialAccount({ ...ctx, impersonatorId: 'staff-1' }, connected[1]!)
    await getDb().update(subscriptions).set({ planId: 'plan-gratis' }).where(eq(subscriptions.workspaceId, ctx.workspaceId))
    await selectActiveAccounts(ctx, [connected[2]!])
    expect(await kinds()).toEqual(['connected', 'connected', 'connected', 'needs_reauth:publish', 'disconnected', 'disabled_by_plan:owner_choice'])
    const rows = await events()
    expect(rows.find(r => r.kind === 'needs_reauth')).toMatchObject({ actor: 'system', socialAccountId: connected[0], username: 'u1' })
    expect(rows.find(r => r.kind === 'disconnected')!.actor).toBe('staff')
    await selectActiveAccounts(ctx, [connected[0]!])
    expect((await kinds()).slice(-2).sort()).toEqual(['disabled_by_plan:owner_choice', 'reactivated:owner_choice'])
  })

  it('a Meta data deletion logs the revoke and strips the name from earlier history', async () => {
    const ctx = await owner('d@x.id')
    await connectAccounts(ctx, 'instagram', [account('ig-77')])
    const [request] = await getDb().insert(dataDeletionRequests).values({ platform: 'instagram', platformUserId: 'ig-77', confirmationCode: 'abc' }).returning()
    const job = { id: 'j', queue: 'meta.data_deletion', payload: { requestId: request!.id }, workspaceId: null, attempts: 1, maxAttempts: 5, runAt: new Date() }
    await dataDeletionJob(job, systemContext(ctx.workspaceId, ctx))
    const rows = await events()
    expect(rows.map(r => [r.kind, r.reason, r.actor, r.username])).toEqual([['connected', null, 'creator', null], ['revoked_by_platform', 'data_deletion', 'platform', null]])
  })
})

describe('/admin/social-connections', () => {
  it('summarises per platform and filters the history', async () => {
    const ctx = await owner('e@x.id', 'plan-kreator')
    const { connected } = await connectAccounts(ctx, 'instagram', [account('1'), account('2')])
    await markNeedsReauth(getDb(), connected[0]!, 'publish')
    await expect(handleConnectCallback(ctx, 'instagram', { error: 'access_denied' }, undefined)).rejects.toBeTruthy()

    const overview = await connectionsOverview(staff(), connectionsOverviewQuery.parse({}))
    const instagram = overview.platforms.find(p => p.platform === 'instagram')!
    expect(instagram).toMatchObject({ available: true, active: 1, needsReauth: 1, workspaces: 1, successRate: 67 })
    expect(instagram.changes).toMatchObject({ connected: 2, connect_failed: 1, needs_reauth: 1 })
    expect(overview.platforms).toHaveLength(7)
    expect(overview.platforms.find(p => p.platform === 'x')!.successRate).toBeNull()
    expect(overview.totals).toMatchObject({ active: 1, needsReauth: 1, successRate: 67 })
    expect(overview.reasons).toEqual(expect.arrayContaining([{ kind: 'connect_failed', reason: 'cancelled', n: 1 }, { kind: 'needs_reauth', reason: 'publish', n: 1 }]))

    const all = await listConnectionEvents(staff(), connectionEventsQuery.parse({}))
    expect(all.meta.total).toBe(4)
    expect(all.items[0]).toMatchObject({ kind: 'connect_failed', workspaceName: 'W e@x.id', accountStatus: null })
    const one = await listConnectionEvents(staff(), connectionEventsQuery.parse({ socialAccountId: connected[0] }))
    expect(one.items.map(i => i.kind)).toEqual(['needs_reauth', 'connected'])
    expect(one.items[0]!.accountStatus).toBe('needs_reauth')
    expect((await listConnectionEvents(staff(), connectionEventsQuery.parse({ kind: 'connect_failed' }))).meta.total).toBe(1)
    expect((await listConnectionEvents(staff(), connectionEventsQuery.parse({ search: 'u2' }))).meta.total).toBe(1)
    expect((await listConnectionEvents(staff(), connectionEventsQuery.parse({ platform: 'tiktok' }))).meta.total).toBe(0)
  })

  it('needs channels.read', async () => {
    await expect(connectionsOverview(staff([]), connectionsOverviewQuery.parse({}))).rejects.toMatchObject({ statusCode: 403 })
    await expect(listConnectionEvents(staff(['links.read']), connectionEventsQuery.parse({}))).rejects.toMatchObject({ statusCode: 403 })
  })
})
