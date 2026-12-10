import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { WorkspaceContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { jobs, mediaAssets, plans, subscriptions, users } from '../../server/core/db/schema'
import { runDue } from '../../server/core/jobs'
import { completeMediaUpload, getMedia, presignMediaUpload } from '../../server/core/media/service'
import { provisionWorkspace } from '../../server/core/registration'
import { setMediaProcessor, type MediaProcessor } from '../../server/core/services/media'
import { fakeStorageDriver } from '../../server/core/services/storage/fake'
import { setStorageDriver } from '../../server/core/services/storage'
import { SEED_PLANS } from '../../shared/utils/plans'
import { testContext, truncate } from './helpers'

let ctx: WorkspaceContext
let down = true
let submitted = 0
const processor: MediaProcessor = {
  name: 'flaky',
  async submit() {
    if (down) throw new TypeError('fetch failed')
    submitted++
  },
  async status() {
    return 'unknown'
  }
}

async function run() {
  await getDb().update(jobs).set({ runAt: new Date(0) }).where(eq(jobs.status, 'queued'))
  await runDue({ ...testContext(), db: getDb() }, { budgetMs: 60_000 })
}

async function uploadVideo() {
  const { mediaId } = await presignMediaUpload(ctx, { filename: 'reel.mov', mime: 'video/quicktime', bytes: 5_000_000 })
  await completeMediaUpload(ctx, mediaId)
  return mediaId
}

beforeAll(async () => {
  setStorageDriver(fakeStorageDriver())
  setMediaProcessor(processor)
  for (const plan of SEED_PLANS) await getDb().insert(plans).values({ id: `plan-${plan.slug}`, ...plan }).onConflictDoNothing()
})
beforeEach(async () => {
  down = true
  submitted = 0
  await truncate('jobs', 'post_media', 'posts', 'media_assets', 'notifications', 'trial_claims', 'subscription_events', 'subscriptions', 'workspace_members', 'workspaces', 'users', 'audit_logs')
  const base = testContext()
  const [user] = await getDb().insert(users).values({ name: 'Rina', email: 'rina@x.id', emailVerified: true }).returning({ id: users.id })
  const { workspaceId } = await provisionWorkspace(base, user!.id, { name: 'Rina', email: 'rina@x.id' })
  await getDb().update(subscriptions).set({ planId: 'plan-kreator', status: 'active' }).where(eq(subscriptions.workspaceId, workspaceId))
  ctx = { ...base, workspaceId, userId: user!.id, role: 'owner', impersonatorId: null }
})
afterAll(async () => {
  setStorageDriver(undefined)
  setMediaProcessor(undefined)
  await closeDb()
})

describe('media processor unreachable', () => {
  it('resubmits a video once the processor is back instead of leaving it "diproses" forever', async () => {
    const mediaId = await uploadVideo()
    await run()
    const [stuck] = await getDb().select().from(mediaAssets).where(eq(mediaAssets.id, mediaId))
    expect(stuck!.status).toBe('processing')
    expect(stuck!.processorRef).toBeNull()

    down = false
    await run()
    const [sent] = await getDb().select().from(mediaAssets).where(eq(mediaAssets.id, mediaId))
    expect(submitted).toBe(1)
    expect(sent!.processorRef).not.toBeNull()
  })

  it('fails with a plain reason after the last attempt', async () => {
    const mediaId = await uploadVideo()
    for (let i = 0; i < 5; i++) await run()
    const view = await getMedia(ctx, mediaId)
    expect(view.status).toBe('failed')
    expect(view.error).toMatch(/Pengolah video sedang tidak bisa dihubungi/)
  })

  it('accepts videos from phones and chat apps (3GP, WebM, M4V)', async () => {
    for (const mime of ['video/3gpp', 'video/webm', 'video/x-m4v'] as const) {
      const { mediaId } = await presignMediaUpload(ctx, { filename: 'clip', mime, bytes: 1_000_000 })
      expect((await getMedia(ctx, mediaId)).kind).toBe('video')
    }
  })
})
