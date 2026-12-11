import { and, asc, count, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { recordAudit } from '../audit'
import { assertPermission, type CoreContext, type StaffContext } from '../context'
import type { Executor } from '../db/client'
import { blogCategories, blogPosts, blogPostTags, blogTags } from '../db/schema'
import { env } from '../env'
import { appError } from '../errors'
import type { JobHandler } from '../jobs/types'
import { htmlToText, markdownToHtml, readingMinutes, sanitizeBlogHtml, slugify } from './html'

const meta = (page: number, limit: number, total: number) => ({ page, limit, total, pageCount: Math.max(1, Math.ceil(total / limit)) })
const audit = (ctx: StaffContext, action: string, targetId: string, metadata?: Record<string, unknown>) =>
  recordAudit(ctx, { audience: 'staff', action, actorId: ctx.staffUserId, actorName: ctx.staffName, impersonatorId: ctx.impersonatorId, targetType: 'blog', targetId, metadata: { ...metadata, ...(ctx.apiKeyId ? { apiKeyId: ctx.apiKeyId } : {}) } })

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const slugField = z.string().trim().toLowerCase().max(80).regex(SLUG, 'Alamat hanya boleh huruf kecil, angka dan tanda hubung.')
const webUrl = z.url({ protocol: /^https?$/, message: 'Alamat harus diawali http:// atau https://.' }).max(2000)
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform(v => v || null)

// ---------------------------------------------------------------- posts

const postFields = {
  title: z.string().trim().min(1, 'Judul wajib diisi.').max(200),
  slug: slugField.optional(),
  content: z.string().max(500_000).optional(),
  /** `markdown` lets agents send what they write natively; it is turned into HTML and sanitized like the rest. */
  contentFormat: z.enum(['html', 'markdown']).optional(),
  excerpt: optionalText(300),
  coverImageUrl: webUrl.nullable().optional(),
  coverImageAlt: optionalText(200),
  categoryId: z.string().max(60).nullable().optional(),
  /** Category by slug or name (API): created when it does not exist yet. Ignored when categoryId is sent. */
  category: z.string().trim().max(80).nullable().optional(),
  /** Tag names; new ones are created. Replaces the post's tags when sent. */
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  status: z.enum(['draft', 'published']).optional(),
  /** Backdate, or set a future time to keep a published post hidden until then. */
  publishedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  autoPublish: z.boolean().optional(),
  authorName: optionalText(100),
  metaTitle: optionalText(70),
  metaDescription: optionalText(170),
  focusKeyword: optionalText(60),
  canonicalUrl: webUrl.nullable().optional(),
  ogImageUrl: webUrl.nullable().optional(),
  noindex: z.boolean().optional()
}
export const postCreateSchema = z.object(postFields)
export const postPatchSchema = z.object({ ...postFields, title: postFields.title.optional() })
export type PostInput = z.infer<typeof postPatchSchema>

export const postListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).default(''),
  status: z.enum(['all', 'draft', 'published']).default('all'),
  categoryId: z.string().max(60).optional(),
  tag: z.string().max(80).optional()
})

/** Stored HTML: markdown converted, sanitized, and an editor's lone empty paragraph treated as no content. */
function normalizeContent(content: string, format: 'html' | 'markdown' = 'html'): string {
  const html = sanitizeBlogHtml(format === 'markdown' ? markdownToHtml(content) : content, env().siteUrl)
  return htmlToText(html) || /<img\s/i.test(html) ? html : ''
}

async function uniqueSlug(db: Executor, table: typeof blogPosts | typeof blogCategories | typeof blogTags, base: string, excludeId?: string): Promise<string> {
  const root = base || 'artikel'
  const rows = await db.select({ id: table.id, slug: table.slug }).from(table).where(or(eq(table.slug, root), ilike(table.slug, `${root}-%`)))
  const taken = new Set(rows.filter(row => row.id !== excludeId).map(row => row.slug))
  if (!taken.has(root)) return root
  for (let n = 2; ; n++) if (!taken.has(`${root}-${n}`)) return `${root}-${n}`
}

async function assertSlugFree(db: Executor, table: typeof blogPosts | typeof blogCategories | typeof blogTags, slug: string, excludeId?: string) {
  const [row] = await db.select({ id: table.id }).from(table).where(and(eq(table.slug, slug), excludeId ? ne(table.id, excludeId) : undefined)).limit(1)
  if (row) throw appError(409, 'Alamat (slug) ini sudah dipakai. Pilih yang lain.', 'CONFLICT', { field: 'slug' })
}

/** A category by id, or by slug / name for API callers (created when missing). */
async function resolveCategoryId(ctx: StaffContext, input: PostInput): Promise<string | null | undefined> {
  if (input.categoryId !== undefined) {
    if (!input.categoryId) return null
    const [row] = await ctx.db.select({ id: blogCategories.id }).from(blogCategories).where(eq(blogCategories.id, input.categoryId)).limit(1)
    if (!row) throw appError(400, 'Kategori tidak ditemukan.', 'VALIDATION_FAILED', { field: 'categoryId' })
    return row.id
  }
  if (input.category === undefined) return undefined
  if (!input.category) return null
  const slug = slugify(input.category)
  const [row] = await ctx.db.select({ id: blogCategories.id }).from(blogCategories)
    .where(or(eq(blogCategories.slug, slug), ilike(blogCategories.name, input.category))).limit(1)
  if (row) return row.id
  return (await createCategory(ctx, categorySchema.parse({ name: input.category, slug: slug || undefined }))).id
}

/** Tag names → ids, creating the missing ones. Matching is by slug, so "Tips Shopee" and "tips-shopee" are one tag. */
async function resolveTagIds(db: Executor, names: string[]): Promise<string[]> {
  const wanted = new Map<string, string>()
  for (const name of names) {
    const slug = slugify(name, 60)
    if (slug && !wanted.has(slug)) wanted.set(slug, name)
  }
  if (!wanted.size) return []
  await db.insert(blogTags).values([...wanted].map(([slug, name]) => ({ slug, name }))).onConflictDoNothing({ target: blogTags.slug })
  const rows = await db.select({ id: blogTags.id, slug: blogTags.slug }).from(blogTags).where(inArray(blogTags.slug, [...wanted.keys()]))
  const bySlug = new Map(rows.map(row => [row.slug, row.id]))
  return [...wanted.keys()].map(slug => bySlug.get(slug)!).filter(Boolean)
}

async function tagsOf(db: Executor, postIds: string[]) {
  if (!postIds.length) return new Map<string, { id: string, slug: string, name: string }[]>()
  const rows = await db.select({ postId: blogPostTags.postId, id: blogTags.id, slug: blogTags.slug, name: blogTags.name })
    .from(blogPostTags).innerJoin(blogTags, eq(blogTags.id, blogPostTags.tagId)).where(inArray(blogPostTags.postId, postIds)).orderBy(asc(blogTags.name))
  const map = new Map<string, { id: string, slug: string, name: string }[]>()
  for (const { postId, ...tag } of rows) map.set(postId, [...(map.get(postId) ?? []), tag])
  return map
}

/** The draft the next `blog.autopublish` run will publish: oldest queued draft that has content. */
function autoPublishQueue(db: Executor) {
  return db.select({ id: blogPosts.id, title: blogPosts.title, createdAt: blogPosts.createdAt }).from(blogPosts)
    .where(and(eq(blogPosts.status, 'draft'), eq(blogPosts.autoPublish, true), ne(blogPosts.content, ''))).orderBy(asc(blogPosts.createdAt), asc(blogPosts.id))
}

export async function listPosts(ctx: StaffContext, query: z.infer<typeof postListQuery>) {
  assertPermission(ctx, 'blog.read')
  const like = `%${query.search}%`
  const where = and(
    query.status !== 'all' ? eq(blogPosts.status, query.status) : undefined,
    query.categoryId ? eq(blogPosts.categoryId, query.categoryId) : undefined,
    query.tag ? sql`exists (select 1 from ${blogPostTags} inner join ${blogTags} on ${blogTags.id} = ${blogPostTags.tagId} where ${blogPostTags.postId} = ${blogPosts.id} and (${blogTags.id} = ${query.tag} or ${blogTags.slug} = ${query.tag}))` : undefined,
    query.search ? or(ilike(blogPosts.title, like), ilike(blogPosts.slug, like)) : undefined
  )
  const [rows, [total], counts, queue] = await Promise.all([
    ctx.db.select({
      id: blogPosts.id, slug: blogPosts.slug, title: blogPosts.title, status: blogPosts.status, publishedAt: blogPosts.publishedAt,
      autoPublish: blogPosts.autoPublish, coverImageUrl: blogPosts.coverImageUrl, authorName: blogPosts.authorName, apiKeyId: blogPosts.apiKeyId,
      hasContent: sql<boolean>`${blogPosts.content} <> ''`, createdAt: blogPosts.createdAt, updatedAt: blogPosts.updatedAt,
      categoryName: blogCategories.name
    }).from(blogPosts).leftJoin(blogCategories, eq(blogCategories.id, blogPosts.categoryId)).where(where)
      .orderBy(sql`${blogPosts.status} = 'published'`, desc(sql`coalesce(${blogPosts.publishedAt}, ${blogPosts.createdAt})`), desc(blogPosts.id))
      .limit(query.limit).offset((query.page - 1) * query.limit),
    ctx.db.select({ n: count() }).from(blogPosts).where(where),
    ctx.db.select({ status: blogPosts.status, n: count() }).from(blogPosts).groupBy(blogPosts.status),
    autoPublishQueue(ctx.db)
  ])
  const position = new Map(queue.map((row, index) => [row.id, index + 1]))
  const tags = await tagsOf(ctx.db, rows.map(row => row.id))
  return {
    items: rows.map(row => ({ ...row, tags: tags.get(row.id) ?? [], queuePosition: position.get(row.id) ?? null })),
    counts: { draft: counts.find(c => c.status === 'draft')?.n ?? 0, published: counts.find(c => c.status === 'published')?.n ?? 0 },
    nextAutoPublish: queue[0] ? { id: queue[0].id, title: queue[0].title } : null,
    meta: meta(query.page, query.limit, total?.n ?? 0)
  }
}

export async function getPost(ctx: StaffContext, idOrSlug: string) {
  assertPermission(ctx, 'blog.read')
  const [post] = await ctx.db.select().from(blogPosts).where(or(eq(blogPosts.id, idOrSlug), eq(blogPosts.slug, idOrSlug))).limit(1)
  if (!post) throw appError(404, 'Artikel tidak ditemukan.', 'NOT_FOUND')
  const tags = (await tagsOf(ctx.db, [post.id])).get(post.id) ?? []
  const queue = post.status === 'draft' && post.autoPublish ? await autoPublishQueue(ctx.db) : []
  const queuePosition = queue.findIndex(row => row.id === post.id) + 1 || null
  return { ...post, tags, queuePosition, url: `${env().siteUrl}/blog/${post.slug}` }
}

export async function createPost(ctx: StaffContext, input: z.infer<typeof postCreateSchema>) {
  assertPermission(ctx, 'blog.write')
  const content = normalizeContent(input.content ?? '', input.contentFormat)
  const status = input.status ?? 'draft'
  if (status === 'published' && !content) throw appError(400, 'Isi artikel masih kosong. Tulis isinya dulu sebelum menerbitkan.', 'VALIDATION_FAILED', { field: 'content' })
  if (input.slug) await assertSlugFree(ctx.db, blogPosts, input.slug)
  const slug = input.slug || await uniqueSlug(ctx.db, blogPosts, slugify(input.title))
  const categoryId = await resolveCategoryId(ctx, input)
  const id = await ctx.db.transaction(async (tx) => {
    const [row] = await tx.insert(blogPosts).values({
      slug, title: input.title, content, excerpt: input.excerpt ?? null,
      coverImageUrl: input.coverImageUrl ?? null, coverImageAlt: input.coverImageAlt ?? null,
      categoryId: categoryId ?? null, status,
      publishedAt: status === 'published' ? (input.publishedAt ? new Date(input.publishedAt) : new Date()) : input.publishedAt ? new Date(input.publishedAt) : null,
      autoPublish: input.autoPublish ?? true,
      authorName: input.authorName ?? (ctx.apiKeyId ? null : ctx.staffName),
      authorStaffId: ctx.apiKeyId ? null : ctx.staffUserId,
      apiKeyId: ctx.apiKeyId ?? null,
      metaTitle: input.metaTitle ?? null, metaDescription: input.metaDescription ?? null, focusKeyword: input.focusKeyword ?? null,
      canonicalUrl: input.canonicalUrl ?? null, ogImageUrl: input.ogImageUrl ?? null, noindex: input.noindex ?? false,
      readingMinutes: readingMinutes(content)
    }).returning({ id: blogPosts.id })
    const tagIds = await resolveTagIds(tx, input.tags ?? [])
    if (tagIds.length) await tx.insert(blogPostTags).values(tagIds.map(tagId => ({ postId: row!.id, tagId })))
    return row!.id
  })
  await audit(ctx, 'blog.post.create', id, { slug, status })
  return getPost(ctx, id)
}

export async function updatePost(ctx: StaffContext, idOrSlug: string, input: PostInput) {
  assertPermission(ctx, 'blog.write')
  const current = await getPost(ctx, idOrSlug)
  const content = input.content !== undefined ? normalizeContent(input.content, input.contentFormat) : current.content
  const status = input.status ?? current.status
  if (status === 'published' && !content) throw appError(400, 'Isi artikel masih kosong. Tulis isinya dulu sebelum menerbitkan.', 'VALIDATION_FAILED', { field: 'content' })
  if (input.slug && input.slug !== current.slug) await assertSlugFree(ctx.db, blogPosts, input.slug, current.id)
  const categoryId = await resolveCategoryId(ctx, input)
  // First publish stamps the time; later publishes keep it unless the writer picks one.
  const publishedAt = input.publishedAt !== undefined
    ? (input.publishedAt ? new Date(input.publishedAt) : status === 'published' ? new Date() : null)
    : status === 'published' && !current.publishedAt ? new Date() : current.publishedAt
  const { tags, category: _category, contentFormat: _format, categoryId: _categoryId, publishedAt: _publishedAt, ...fields } = input
  await ctx.db.transaction(async (tx) => {
    await tx.update(blogPosts).set({
      ...fields,
      content,
      status,
      publishedAt,
      ...(categoryId !== undefined && { categoryId }),
      readingMinutes: readingMinutes(content),
      updatedAt: new Date()
    }).where(eq(blogPosts.id, current.id))
    if (tags) {
      const tagIds = await resolveTagIds(tx, tags)
      await tx.delete(blogPostTags).where(eq(blogPostTags.postId, current.id))
      if (tagIds.length) await tx.insert(blogPostTags).values(tagIds.map(tagId => ({ postId: current.id, tagId })))
    }
  })
  await audit(ctx, status !== current.status ? (status === 'published' ? 'blog.post.publish' : 'blog.post.unpublish') : 'blog.post.update', current.id, { slug: input.slug ?? current.slug })
  return getPost(ctx, current.id)
}

export async function deletePost(ctx: StaffContext, idOrSlug: string) {
  assertPermission(ctx, 'blog.write')
  const post = await getPost(ctx, idOrSlug)
  await ctx.db.delete(blogPosts).where(eq(blogPosts.id, post.id))
  await audit(ctx, 'blog.post.delete', post.id, { slug: post.slug, title: post.title })
}

// ---------------------------------------------------------------- categories

const categoryFields = {
  name: z.string().trim().min(2, 'Nama kategori minimal 2 karakter.').max(80),
  slug: slugField.optional(),
  description: optionalText(500),
  metaTitle: optionalText(70),
  metaDescription: optionalText(170),
  order: z.number().int().min(0).max(999).optional()
}
export const categorySchema = z.object(categoryFields)
export const categoryPatchSchema = z.object({ ...categoryFields, name: categoryFields.name.optional() })

export async function listCategories(ctx: StaffContext) {
  assertPermission(ctx, 'blog.read')
  const rows = await ctx.db.select({
    id: blogCategories.id, slug: blogCategories.slug, name: blogCategories.name, description: blogCategories.description,
    metaTitle: blogCategories.metaTitle, metaDescription: blogCategories.metaDescription, order: blogCategories.order,
    postCount: sql<number>`(select count(*)::int from ${blogPosts} where ${blogPosts.categoryId} = ${blogCategories.id})`
  }).from(blogCategories).orderBy(asc(blogCategories.order), asc(blogCategories.name))
  return { items: rows }
}

export async function createCategory(ctx: StaffContext, input: z.infer<typeof categorySchema>) {
  assertPermission(ctx, 'blog.write')
  if (input.slug) await assertSlugFree(ctx.db, blogCategories, input.slug)
  const slug = input.slug || await uniqueSlug(ctx.db, blogCategories, slugify(input.name) || 'kategori')
  const [row] = await ctx.db.insert(blogCategories).values({ ...input, slug }).returning()
  await audit(ctx, 'blog.category.create', row!.id, { slug })
  return row!
}

export async function updateCategory(ctx: StaffContext, id: string, input: z.infer<typeof categoryPatchSchema>) {
  assertPermission(ctx, 'blog.write')
  if (input.slug) await assertSlugFree(ctx.db, blogCategories, input.slug, id)
  const [row] = await ctx.db.update(blogCategories).set({ ...input, updatedAt: new Date() }).where(eq(blogCategories.id, id)).returning()
  if (!row) throw appError(404, 'Kategori tidak ditemukan.', 'NOT_FOUND')
  await audit(ctx, 'blog.category.update', id, { slug: row.slug })
  return row
}

/** Posts in the category stay; they just lose it ("Tanpa kategori"). */
export async function deleteCategory(ctx: StaffContext, id: string) {
  assertPermission(ctx, 'blog.write')
  const [row] = await ctx.db.delete(blogCategories).where(eq(blogCategories.id, id)).returning({ slug: blogCategories.slug })
  if (!row) throw appError(404, 'Kategori tidak ditemukan.', 'NOT_FOUND')
  await audit(ctx, 'blog.category.delete', id, { slug: row.slug })
}

// ---------------------------------------------------------------- tags

export const tagSchema = z.object({ name: z.string().trim().min(1, 'Nama tag wajib diisi.').max(50), slug: slugField.optional() })
export const tagPatchSchema = tagSchema.partial()
export const tagListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  search: z.string().trim().max(100).default('')
})

export async function listTags(ctx: StaffContext, query: z.infer<typeof tagListQuery>) {
  assertPermission(ctx, 'blog.read')
  const where = query.search ? or(ilike(blogTags.name, `%${query.search}%`), ilike(blogTags.slug, `%${query.search}%`)) : undefined
  const [items, [total]] = await Promise.all([
    ctx.db.select({
      id: blogTags.id, slug: blogTags.slug, name: blogTags.name,
      postCount: sql<number>`(select count(*)::int from ${blogPostTags} where ${blogPostTags.tagId} = ${blogTags.id})`
    }).from(blogTags).where(where).orderBy(asc(blogTags.name)).limit(query.limit).offset((query.page - 1) * query.limit),
    ctx.db.select({ n: count() }).from(blogTags).where(where)
  ])
  return { items, meta: meta(query.page, query.limit, total?.n ?? 0) }
}

export async function createTag(ctx: StaffContext, input: z.infer<typeof tagSchema>) {
  assertPermission(ctx, 'blog.write')
  const slug = input.slug || slugify(input.name, 60)
  if (!slug) throw appError(400, 'Nama tag harus berisi huruf atau angka.', 'VALIDATION_FAILED', { field: 'name' })
  await assertSlugFree(ctx.db, blogTags, slug)
  const [row] = await ctx.db.insert(blogTags).values({ name: input.name, slug }).returning()
  await audit(ctx, 'blog.tag.create', row!.id, { slug })
  return row!
}

export async function updateTag(ctx: StaffContext, id: string, input: z.infer<typeof tagPatchSchema>) {
  assertPermission(ctx, 'blog.write')
  if (input.slug) await assertSlugFree(ctx.db, blogTags, input.slug, id)
  const [row] = await ctx.db.update(blogTags).set({ ...input, updatedAt: new Date() }).where(eq(blogTags.id, id)).returning()
  if (!row) throw appError(404, 'Tag tidak ditemukan.', 'NOT_FOUND')
  await audit(ctx, 'blog.tag.update', id, { slug: row.slug })
  return row
}

export async function deleteTag(ctx: StaffContext, id: string) {
  assertPermission(ctx, 'blog.write')
  const [row] = await ctx.db.delete(blogTags).where(eq(blogTags.id, id)).returning({ slug: blogTags.slug })
  if (!row) throw appError(404, 'Tag tidak ditemukan.', 'NOT_FOUND')
  await audit(ctx, 'blog.tag.delete', id, { slug: row.slug })
}

// ---------------------------------------------------------------- daily auto-publish

/**
 * Publishes the oldest queued draft (one per slot). The slot is stored on the post inside the same transaction,
 * so a retried or doubled job finds it and publishes nothing more. Drafts without content are skipped.
 */
export async function autopublishOldestDraft(ctx: Pick<CoreContext, 'db' | 'log' | 'ip' | 'userAgent'>, slot: Date) {
  const published = await ctx.db.transaction(async (tx) => {
    const [done] = await tx.select({ id: blogPosts.id }).from(blogPosts).where(and(isNotNull(blogPosts.autoPublishedSlot), eq(blogPosts.autoPublishedSlot, slot))).limit(1)
    if (done) return null
    const [next] = await tx.select({ id: blogPosts.id, slug: blogPosts.slug, title: blogPosts.title, publishedAt: blogPosts.publishedAt }).from(blogPosts)
      .where(and(eq(blogPosts.status, 'draft'), eq(blogPosts.autoPublish, true), ne(blogPosts.content, '')))
      .orderBy(asc(blogPosts.createdAt), asc(blogPosts.id)).limit(1).for('update', { skipLocked: true })
    if (!next) return null
    const now = new Date()
    // A future date set on the draft is honoured (it shows from then); otherwise it goes live now.
    await tx.update(blogPosts).set({ status: 'published', publishedAt: next.publishedAt && next.publishedAt > now ? next.publishedAt : now, autoPublishedSlot: slot, updatedAt: now })
      .where(eq(blogPosts.id, next.id))
    return next
  })
  if (published) {
    await recordAudit(ctx, { audience: 'staff', action: 'blog.post.autopublish', actorName: 'Sistem', targetType: 'blog', targetId: published.id, metadata: { slug: published.slug, slot: slot.toISOString() } })
    ctx.log.info('blog.autopublished', { postId: published.id, slug: published.slug })
  }
  return published
}

export const blogAutopublishJob: JobHandler = async (job, ctx) => {
  const slot = typeof job.payload.slot === 'string' ? new Date(job.payload.slot) : job.runAt
  await autopublishOldestDraft(ctx, slot)
}
