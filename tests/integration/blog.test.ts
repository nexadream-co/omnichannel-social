import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { authenticateApiKey, createApiKey, listApiKeys, revokeApiKey } from '../../server/core/api-keys'
import { getPublishedPost, listPublishedPosts, sitemapBlog } from '../../server/core/blog/public'
import { autopublishOldestDraft, blogAutopublishJob, createPost, deleteCategory, listPosts, updatePost } from '../../server/core/blog/service'
import type { StaffContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { blogCategories, blogPosts, blogTags, jobs, jobSchedules, roles, staffApiKeys, staffUsers } from '../../server/core/db/schema'
import { fireDueSchedules } from '../../server/core/jobs/schedules'
import { testContext, truncate } from './helpers'

const ALL = ['blog.read', 'blog.write', 'api-keys.read', 'api-keys.write']
const staff = (permissions: string[] = ALL): StaffContext =>
  ({ ...testContext(), staffUserId: 'staff-editor', staffName: 'Rina Editor', permissions: new Set(permissions), isSuperAdmin: false, impersonatorId: null })
const body = (words = 320) => `<p>${'kata '.repeat(words)}</p>`
const DAY = 86_400_000

beforeEach(async () => {
  await truncate('blog_post_tags', 'blog_posts', 'blog_tags', 'blog_categories', 'staff_api_keys', 'staff_users', 'roles', 'audit_logs', 'rate_limit_buckets', 'jobs')
  await getDb().insert(roles).values({ id: 'role-admin', slug: 'admin', name: 'Admin', isSystem: true })
  await getDb().insert(staffUsers).values({ id: 'staff-editor', name: 'Rina Editor', email: 'rina@socialz.id', roleId: 'role-admin' })
})
afterAll(closeDb)

describe('blog posts', () => {
  it('creates a draft with a unique slug, new tags and a category by name', async () => {
    const ctx = staff()
    const a = await createPost(ctx, { title: 'Tips Jualan Affiliate', content: body(), tags: ['Shopee', 'shopee', 'Tips Pemula'], category: 'Panduan' })
    const b = await createPost(ctx, { title: 'Tips Jualan Affiliate', content: '<p>x</p>', category: 'panduan' })
    expect(a.status).toBe('draft')
    expect(a.slug).toBe('tips-jualan-affiliate')
    expect(b.slug).toBe('tips-jualan-affiliate-2')
    expect(a.tags.map(t => t.name).sort()).toEqual(['Shopee', 'Tips Pemula'])
    expect(a.categoryId).toBe(b.categoryId)
    expect(await getDb().select().from(blogCategories)).toHaveLength(1)
    expect(a.authorName).toBe('Rina Editor')
  })

  it('sanitizes content, accepts markdown and refuses to publish an empty post', async () => {
    const ctx = staff()
    const md = await createPost(ctx, { title: 'Markdown', content: '## Bagian\n\nHalo <script>x</script>', contentFormat: 'markdown' })
    expect(md.content).toBe('<h2>Bagian</h2>\n<p>Halo </p>')
    await expect(createPost(ctx, { title: 'Kosong', content: '<p></p>', status: 'published' })).rejects.toMatchObject({ statusCode: 400 })
    const empty = await createPost(ctx, { title: 'Kosong', content: '<p></p>' })
    expect(empty.content).toBe('')
  })

  it('needs blog.write to write and refuses a taken slug', async () => {
    await expect(createPost(staff(['blog.read']), { title: 'X' })).rejects.toMatchObject({ statusCode: 403 })
    const ctx = staff()
    await createPost(ctx, { title: 'Satu', slug: 'sama' })
    await expect(createPost(ctx, { title: 'Dua', slug: 'sama' })).rejects.toMatchObject({ statusCode: 409 })
  })

  it('stamps the first publish time and keeps it when republished', async () => {
    const ctx = staff()
    const post = await createPost(ctx, { title: 'Terbit', content: body() })
    const published = await updatePost(ctx, post.id, { status: 'published' })
    expect(published.publishedAt).toBeInstanceOf(Date)
    await updatePost(ctx, post.id, { status: 'draft' })
    const again = await updatePost(ctx, post.slug, { status: 'published', tags: ['Baru'] })
    expect(again.publishedAt!.getTime()).toBe(published.publishedAt!.getTime())
    expect(again.tags.map(t => t.name)).toEqual(['Baru'])
  })

  it('keeps posts when their category is deleted', async () => {
    const ctx = staff()
    const post = await createPost(ctx, { title: 'Ada kategori', category: 'Hapus saya' })
    await deleteCategory(ctx, post.categoryId!)
    const [row] = await getDb().select().from(blogPosts).where(eq(blogPosts.id, post.id))
    expect(row!.categoryId).toBeNull()
  })
})

describe('daily auto-publish', () => {
  it('publishes only the oldest queued draft with content, once per slot', async () => {
    const ctx = staff()
    const old = Date.now() - 5 * DAY
    const held = await createPost(ctx, { title: 'Ditahan', content: body(), autoPublish: false })
    const empty = await createPost(ctx, { title: 'Kosong', content: '' })
    const first = await createPost(ctx, { title: 'Pertama', content: body() })
    const second = await createPost(ctx, { title: 'Kedua', content: body() })
    for (const [id, age] of [[held.id, 1], [empty.id, 2], [first.id, 3], [second.id, 4]] as const) {
      await getDb().update(blogPosts).set({ createdAt: new Date(old + age * 60_000) }).where(eq(blogPosts.id, id))
    }
    const list = await listPosts(ctx, { page: 1, limit: 20, search: '', status: 'all' })
    expect(list.nextAutoPublish?.id).toBe(first.id)
    expect(list.items.find(p => p.id === second.id)?.queuePosition).toBe(2)

    const slot = new Date('2026-12-10T01:00:00Z')
    expect((await autopublishOldestDraft(testContext(), slot))?.id).toBe(first.id)
    // A retried or doubled job for the same slot publishes nothing more.
    expect(await autopublishOldestDraft(testContext(), slot)).toBeNull()
    await blogAutopublishJob({ id: 'j', queue: 'blog.autopublish', payload: { slot: slot.toISOString() }, workspaceId: null, attempts: 2, maxAttempts: 3, runAt: slot }, testContext())
    const rows = await getDb().select({ id: blogPosts.id, status: blogPosts.status }).from(blogPosts)
    expect(rows.filter(r => r.status === 'published').map(r => r.id)).toEqual([first.id])
    // The next day takes the next one; held and empty drafts are never picked.
    expect((await autopublishOldestDraft(testContext(), new Date(slot.getTime() + DAY)))?.id).toBe(second.id)
    expect(await autopublishOldestDraft(testContext(), new Date(slot.getTime() + 2 * DAY))).toBeNull()
  })

  it('is scheduled every day at 08:00 WIB', async () => {
    const [schedule] = await getDb().select().from(jobSchedules).where(eq(jobSchedules.name, 'blog.autopublish'))
    expect(schedule).toMatchObject({ cron: '0 8 * * *', tz: 'Asia/Jakarta', enabled: true })
    await getDb().update(jobSchedules).set({ lastSlot: null }).where(eq(jobSchedules.name, 'blog.autopublish'))
    const fired = await fireDueSchedules(getDb(), new Date('2027-01-05T01:02:00Z')) // 08:02 WIB
    expect(fired).toContain('blog.autopublish')
    const [job] = await getDb().select().from(jobs).where(eq(jobs.queue, 'blog.autopublish'))
    expect(job!.payload).toEqual({ slot: '2027-01-05T01:00:00.000Z' })
  })
})

describe('public blog', () => {
  it('lists live posts only, hides future and noindex ones from the sitemap', async () => {
    const ctx = staff()
    const live = await createPost(ctx, { title: 'Live', content: body(), status: 'published', category: 'Tips', tags: ['A'] })
    await createPost(ctx, { title: 'Nanti', content: body(), status: 'published', publishedAt: new Date(Date.now() + DAY).toISOString() })
    await createPost(ctx, { title: 'Draf', content: body() })
    await createPost(ctx, { title: 'Rahasia', content: body(), status: 'published', noindex: true })
    const list = await listPublishedPosts(getDb(), { page: 1, limit: 12 })
    expect(list.items.map(p => p.title).sort()).toEqual(['Live', 'Rahasia'])
    expect(list.items[0]!.excerpt.length).toBeLessThanOrEqual(180)
    await expect(getPublishedPost(getDb(), 'nanti')).rejects.toMatchObject({ statusCode: 404 })
    const post = await getPublishedPost(getDb(), live.slug)
    expect(post.category).toEqual({ slug: 'tips', name: 'Tips' })
    expect(post.related.map(p => p.slug)).toEqual(['rahasia'])
    expect((await sitemapBlog(getDb())).map(u => u.path)).toEqual(['/blog', '/blog/live', '/blog/kategori/tips'])
    await createPost(ctx, { title: 'Live dua', content: body(), status: 'published', tags: ['A'] })
    expect((await sitemapBlog(getDb())).map(u => u.path)).toContain('/blog/tag/a')
    await expect(listPublishedPosts(getDb(), { page: 1, limit: 12, category: 'tidak-ada' })).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('staff API keys', () => {
  it('shows the key once, authenticates with exactly its scopes and stops after revoke', async () => {
    const admin = staff()
    const created = await createApiKey(admin, { name: 'Agen blog', scopes: ['blog.read', 'blog.write'] })
    expect(created.key).toMatch(/^sza_[\w-]{40}$/)
    const [stored] = await getDb().select().from(staffApiKeys)
    expect(stored!.keyHash).not.toContain(created.key)
    expect((await listApiKeys(admin)).items[0]).not.toHaveProperty('keyHash')

    const ctx = await authenticateApiKey(testContext(), created.key)
    expect([...ctx.permissions].sort()).toEqual(['blog.read', 'blog.write'])
    const post = await createPost(ctx, { title: 'Dari agen', content: '# Halo\n\nIsi.', contentFormat: 'markdown', tags: ['AI'] })
    expect(post).toMatchObject({ status: 'draft', authorStaffId: null, apiKeyId: created.id, authorName: null })
    await expect(createApiKey(ctx, { name: 'x', scopes: ['blog.read'] })).rejects.toMatchObject({ statusCode: 403 })

    await revokeApiKey(admin, created.id)
    await expect(authenticateApiKey(testContext(), created.key)).rejects.toMatchObject({ statusCode: 401 })
    await expect(authenticateApiKey(testContext(), 'sza_wrong')).rejects.toMatchObject({ statusCode: 401 })
    await expect(authenticateApiKey(testContext(), null)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('never gives a key more than its maker has, and expires keys and keys of deactivated staff', async () => {
    await expect(createApiKey(staff(['api-keys.write', 'blog.read']), { name: 'Lebih', scopes: ['blog.write'] })).rejects.toMatchObject({ statusCode: 403 })
    const admin = staff()
    const expiring = await createApiKey(admin, { name: 'Sebentar', scopes: ['blog.read'], expiresInDays: 1 })
    await getDb().update(staffApiKeys).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(staffApiKeys.id, expiring.id))
    await expect(authenticateApiKey(testContext(), expiring.key)).rejects.toMatchObject({ statusCode: 401 })
    const other = await createApiKey(admin, { name: 'Pembuat nonaktif', scopes: ['blog.read'] })
    await getDb().update(staffUsers).set({ isActive: false }).where(eq(staffUsers.id, 'staff-editor'))
    await expect(authenticateApiKey(testContext(), other.key)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('creates tags by slug so agents do not duplicate them', async () => {
    const ctx = staff()
    await createPost(ctx, { title: 'A', tags: ['Tips Shopee'] })
    await createPost(ctx, { title: 'B', tags: ['tips shopee', 'TIPS-SHOPEE'] })
    expect(await getDb().select().from(blogTags)).toHaveLength(1)
  })
})
