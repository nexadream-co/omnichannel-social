import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fakeCreatorInfo, resetFakeChannels } from '../../server/core/channels/fake'
import type { WorkspaceContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { jobs, mediaAssets, plans, postTargets, publishAttempts, socialAccounts, subscriptions, users } from '../../server/core/db/schema'
import { resetEnvCache } from '../../server/core/env'
import { runDue } from '../../server/core/jobs'
import { setInlinePollDelays } from '../../server/core/publishing/pipeline'
import { createPost, postListQuerySchema } from '../../server/core/publishing/service'
import { researchSchema } from '../../server/core/hashtags/research'
import { provisionWorkspace } from '../../server/core/registration'
import { connectAccounts, decryptAccount, freshAccount, handleConnectCallback, pkceVerifier, startConnect, tiktokCreatorInfo } from '../../server/core/social-accounts'
import { SEED_PLANS } from '../../shared/utils/plans'
import { testContext, truncate } from './helpers'

let ctx: WorkspaceContext
let tiktokId: string
let xId: string
let youtubeId: string
let videoId: string
let imageId: string

const account = (externalId: string, username: string, expiresAt: Date | null = null) => ({ externalId, username, avatarUrl: null, accessToken: `tok-${externalId}`, refreshToken: `ref-${externalId}`, tokenExpiresAt: expiresAt, scopes: [], meta: { username } })

async function run(times = 1) {
  for (let i = 0; i < times; i++) {
    await getDb().update(jobs).set({ runAt: new Date(0) }).where(eq(jobs.status, 'queued'))
    await runDue({ ...testContext(), db: getDb() }, { budgetMs: 60_000 })
  }
}
const target = async (accountId: string) => (await getDb().select().from(postTargets).where(eq(postTargets.socialAccountId, accountId)))[0]!

beforeAll(async () => {
  process.env.ADAPTER_MODE = 'fake'
  resetEnvCache()
  setInlinePollDelays([0, 0])
  for (const plan of SEED_PLANS) await getDb().insert(plans).values({ id: `plan-${plan.slug}`, ...plan }).onConflictDoNothing()
})
beforeEach(async () => {
  resetFakeChannels()
  await truncate('jobs', 'publish_attempts', 'platform_publish_ledger', 'post_targets', 'post_media', 'posts', 'media_assets', 'social_accounts', 'channel_connect_sessions', 'rate_limit_buckets', 'notifications', 'trial_claims', 'subscription_events', 'subscriptions', 'workspace_members', 'workspaces', 'users', 'app_settings', 'audit_logs')
  const base = testContext()
  const [user] = await getDb().insert(users).values({ name: 'Rina', email: 'rina@x.id', emailVerified: true }).returning({ id: users.id })
  const { workspaceId } = await provisionWorkspace(base, user!.id, { name: 'Rina', email: 'rina@x.id' })
  await getDb().update(subscriptions).set({ planId: 'plan-pro', status: 'active' }).where(eq(subscriptions.workspaceId, workspaceId))
  ctx = { ...base, workspaceId, userId: user!.id, role: 'owner', impersonatorId: null }
  ;[tiktokId] = (await connectAccounts(ctx, 'tiktok', [account('tt-1', 'rina.shop')])).connected
  ;[xId] = (await connectAccounts(ctx, 'x', [account('x-1', 'rinashop')])).connected
  ;[youtubeId] = (await connectAccounts(ctx, 'youtube', [account('UC-1', 'Rina Shop')])).connected
  const [video] = await getDb().insert(mediaAssets).values({ workspaceId, r2Key: `k/${Date.now()}.mp4`, mime: 'video/mp4', kind: 'video', bytes: 5000, width: 1080, height: 1920, durationMs: 20_000, codec: 'h264', status: 'ready', publicUrl: 'https://media.test/a.mp4' }).returning()
  const [image] = await getDb().insert(mediaAssets).values({ workspaceId, r2Key: `k/${Date.now()}.jpg`, mime: 'image/jpeg', kind: 'image', bytes: 1000, width: 1080, height: 1350, status: 'ready', publicUrl: 'https://media.test/a.jpg' }).returning()
  videoId = video!.id
  imageId = image!.id
})
afterAll(closeDb)

describe('TikTok', () => {
  it('refuses to schedule until the creator picks who can see the post', async () => {
    await expect(createPost(ctx, { caption: 'Racun hari ini', mediaIds: [videoId], targets: [{ socialAccountId: tiktokId }], mode: 'now' }))
      .rejects.toMatchObject({ statusCode: 422, data: { issues: [expect.objectContaining({ code: 'channel.tiktok.privacyRequired' })] } })
    await expect(createPost(ctx, { caption: 'x', mediaIds: [videoId], targets: [{ socialAccountId: tiktokId, tiktok: { privacy: 'SELF_ONLY', disclose: true, brandedContent: true } }], mode: 'now' }))
      .rejects.toMatchObject({ statusCode: 422, data: { issues: [expect.objectContaining({ code: 'channel.tiktok.brandedNotPrivate' })] } })
  })

  it('publishes with a receipt, then confirms it in the background (never publishing twice)', async () => {
    await createPost(ctx, { caption: 'Racun skincare', mediaIds: [videoId], targets: [{ socialAccountId: tiktokId, tiktok: { privacy: 'PUBLIC_TO_EVERYONE', allowComments: true } }], mode: 'now' })
    await run()
    let row = await target(tiktokId)
    expect(row.status).toBe('publish_unknown')
    expect(row.step).toBe('confirming')
    expect(row.options).toMatchObject({ tiktok: { privacy: 'PUBLIC_TO_EVERYONE', allowComments: true } })
    await run(2) // pending once, then done
    row = await target(tiktokId)
    expect(row.status).toBe('published')
    expect(row.externalId).toMatch(/^fake-post-/)
    expect(row.platformCaption).toBe('Racun skincare')
    const steps = (await getDb().select().from(publishAttempts)).map(a => `${a.step}:${a.outcome}`)
    expect(steps.filter(s => s.startsWith('publish:'))).toEqual(['publish:accepted'])
    expect(steps).toContain('confirm:published')
  })

  it('fails the post when the creator may no longer choose that audience', async () => {
    await createPost(ctx, { caption: 'Promo', mediaIds: [videoId], targets: [{ socialAccountId: tiktokId, tiktok: { privacy: 'FOLLOWER_OF_CREATOR' } }], mode: 'now' })
    await run()
    const row = await target(tiktokId)
    expect(row.status).toBe('failed')
    expect(row.lastErrorCode).toBe('validation')
  })

  it('creator info is workspace-scoped and TikTok-only', async () => {
    fakeCreatorInfo.privacyOptions = ['SELF_ONLY']
    await expect(tiktokCreatorInfo(ctx, tiktokId)).resolves.toMatchObject({ nickname: 'Kreator Demo', privacyOptions: ['SELF_ONLY'] })
    await expect(tiktokCreatorInfo(ctx, xId)).rejects.toMatchObject({ statusCode: 404 })
    await expect(tiktokCreatorInfo({ ...ctx, workspaceId: 'other' }, tiktokId)).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('X and YouTube', () => {
  it('publish through the same pipeline: X uploads media first, YouTube posts a Short', async () => {
    await createPost(ctx, { caption: 'Cek link: https://s.test/abc', mediaIds: [videoId], targets: [{ socialAccountId: xId }, { socialAccountId: youtubeId }], mode: 'now' })
    await run(3)
    expect((await target(xId)).status).toBe('published')
    const yt = await target(youtubeId)
    expect(yt.status).toBe('published')
    expect(yt.format).toBe('reel')
  })

  it('X counts a link as 23 characters', async () => {
    const caption = `${'a'.repeat(250)} https://example.com/very/long/path/that/is/way/longer/than/23`
    await expect(createPost(ctx, { caption, mediaIds: [], targets: [{ socialAccountId: xId }], mode: 'now' })).resolves.toBeTruthy()
    await expect(createPost(ctx, { caption: `${'a'.repeat(260)} https://e.co`, mediaIds: [], targets: [{ socialAccountId: xId }], mode: 'now' }))
      .rejects.toMatchObject({ statusCode: 422 })
  })

  it('YouTube takes videos only', async () => {
    await expect(createPost(ctx, { caption: 'Foto', mediaIds: [imageId], targets: [{ socialAccountId: youtubeId }], mode: 'now' }))
      .rejects.toMatchObject({ statusCode: 422 })
  })
})

describe('LinkedIn and YouTube videos', () => {
  it('LinkedIn posts text and photos through the pipeline', async () => {
    const [linkedinId] = (await connectAccounts(ctx, 'linkedin', [account('li-1', 'Rina')])).connected
    await createPost(ctx, { caption: 'Halo #kerja', mediaIds: [], targets: [{ socialAccountId: linkedinId! }], mode: 'now' })
    await run(2)
    expect((await target(linkedinId!)).status).toBe('published')
  })

  it('a landscape video goes to YouTube as a regular video', async () => {
    await getDb().update(mediaAssets).set({ width: 1920, height: 1080, durationMs: 400_000 }).where(eq(mediaAssets.id, videoId))
    await createPost(ctx, { caption: 'Review lengkap', mediaIds: [videoId], targets: [{ socialAccountId: youtubeId }], mode: 'now' })
    await run(2)
    const row = await target(youtubeId)
    expect([row.format, row.status]).toEqual(['feed', 'published'])
  })

  it('post filters and tag research accept every platform', async () => {
    expect(postListQuerySchema.parse({ platform: 'linkedin' }).platform).toBe('linkedin')
    expect(researchSchema.parse({ caption: 'x', platforms: ['tiktok', 'x', 'youtube', 'linkedin'] }).platforms).toHaveLength(4)
  })
})

describe('connecting and tokens', () => {
  it('X connects with PKCE derived from the state', async () => {
    const { url, cookie } = await startConnect({ ...ctx, emailVerified: true }, 'x')
    const state = cookie.split('.')[1]!
    expect(url).toContain(`state=${state}`)
    expect(pkceVerifier(state)).toHaveLength(43)
    expect(pkceVerifier(state)).toBe(pkceVerifier(state))
    expect(pkceVerifier(state)).not.toBe(pkceVerifier(`${state}x`))
    await getDb().delete(socialAccounts).where(eq(socialAccounts.platform, 'x'))
    await expect(handleConnectCallback(ctx, 'x', { code: 'fake-x', state }, cookie)).resolves.toEqual({ kind: 'connected', count: 1 })
  })

  it('renews a token about to expire right before use, once, under a lock', async () => {
    await getDb().update(socialAccounts).set({ tokenExpiresAt: new Date(Date.now() + 60_000) }).where(eq(socialAccounts.id, xId))
    const [row] = await getDb().select().from(socialAccounts).where(eq(socialAccounts.id, xId))
    const [a, b] = await Promise.all([freshAccount(getDb(), row!), freshAccount(getDb(), row!)])
    expect(a.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 86_400_000)
    expect(b.tokenExpiresAt!.getTime()).toBe(a.tokenExpiresAt!.getTime())
    expect(decryptAccount(a).accessToken).toBe('tok-x-1')
    // A token with plenty of time left is used as it is.
    const [later] = await getDb().select().from(socialAccounts).where(eq(socialAccounts.id, xId))
    expect((await freshAccount(getDb(), later!)).updatedAt.getTime()).toBe(later!.updatedAt.getTime())
  })
})
