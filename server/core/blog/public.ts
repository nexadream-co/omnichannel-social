import { and, asc, count, desc, eq, ilike, lte, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Executor } from '../db/client'
import { blogCategories, blogPosts, blogPostTags, blogTags } from '../db/schema'
import { appError } from '../errors'
import { prepareForReading, summarize } from './html'

/** Live = published and its publish time has come (a future time keeps it hidden until then). */
const live = () => and(eq(blogPosts.status, 'published'), lte(blogPosts.publishedAt, sql`now()`))
const meta = (page: number, limit: number, total: number) => ({ page, limit, total, pageCount: Math.max(1, Math.ceil(total / limit)) })

const cardColumns = {
  id: blogPosts.id, slug: blogPosts.slug, title: blogPosts.title, excerpt: blogPosts.excerpt, content: blogPosts.content,
  coverImageUrl: blogPosts.coverImageUrl, coverImageAlt: blogPosts.coverImageAlt, publishedAt: blogPosts.publishedAt,
  readingMinutes: blogPosts.readingMinutes, categorySlug: blogCategories.slug, categoryName: blogCategories.name
}
function toCard<T extends { content: string, excerpt: string | null, categorySlug: string | null, categoryName: string | null }>({ content, categorySlug, categoryName, ...row }: T) {
  return { ...row, excerpt: row.excerpt || summarize(content, 180), category: categorySlug ? { slug: categorySlug, name: categoryName! } : null }
}

export const publicListQuery = z.object({
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(30).default(12),
  category: z.string().max(80).optional(),
  tag: z.string().max(80).optional(),
  search: z.string().trim().max(100).optional()
})

export async function listPublishedPosts(db: Executor, query: z.infer<typeof publicListQuery>) {
  const [category] = query.category ? await db.select().from(blogCategories).where(eq(blogCategories.slug, query.category)).limit(1) : []
  if (query.category && !category) throw appError(404, 'Kategori tidak ditemukan.', 'NOT_FOUND')
  const [tag] = query.tag ? await db.select().from(blogTags).where(eq(blogTags.slug, query.tag)).limit(1) : []
  if (query.tag && !tag) throw appError(404, 'Tag tidak ditemukan.', 'NOT_FOUND')
  const where = and(
    live(),
    category ? eq(blogPosts.categoryId, category.id) : undefined,
    tag ? sql`exists (select 1 from ${blogPostTags} where ${blogPostTags.postId} = ${blogPosts.id} and ${blogPostTags.tagId} = ${tag.id})` : undefined,
    query.search ? or(ilike(blogPosts.title, `%${query.search}%`), ilike(blogPosts.excerpt, `%${query.search}%`)) : undefined
  )
  const [rows, [total]] = await Promise.all([
    db.select(cardColumns).from(blogPosts).leftJoin(blogCategories, eq(blogCategories.id, blogPosts.categoryId)).where(where)
      .orderBy(desc(blogPosts.publishedAt), desc(blogPosts.id)).limit(query.limit).offset((query.page - 1) * query.limit),
    db.select({ n: count() }).from(blogPosts).where(where)
  ])
  return {
    items: rows.map(toCard),
    category: category ? { slug: category.slug, name: category.name, description: category.description, metaTitle: category.metaTitle, metaDescription: category.metaDescription } : null,
    tag: tag ? { slug: tag.slug, name: tag.name } : null,
    meta: meta(query.page, query.limit, total?.n ?? 0)
  }
}

/** Categories that have at least one live post, for the blog's category bar. */
export async function listPublicCategories(db: Executor) {
  const n = sql<number>`count(${blogPosts.id})::int`
  return db.select({ slug: blogCategories.slug, name: blogCategories.name, postCount: n }).from(blogCategories)
    .innerJoin(blogPosts, and(eq(blogPosts.categoryId, blogCategories.id), live()))
    .groupBy(blogCategories.id).orderBy(asc(blogCategories.order), asc(blogCategories.name))
}

export async function getPublishedPost(db: Executor, slug: string) {
  const [row] = await db.select({ post: blogPosts, categorySlug: blogCategories.slug, categoryName: blogCategories.name }).from(blogPosts)
    .leftJoin(blogCategories, eq(blogCategories.id, blogPosts.categoryId)).where(and(eq(blogPosts.slug, slug), live())).limit(1)
  if (!row) throw appError(404, 'Artikel tidak ditemukan.', 'NOT_FOUND')
  const { post } = row
  const [tags, related] = await Promise.all([
    db.select({ slug: blogTags.slug, name: blogTags.name }).from(blogPostTags).innerJoin(blogTags, eq(blogTags.id, blogPostTags.tagId))
      .where(eq(blogPostTags.postId, post.id)).orderBy(asc(blogTags.name)),
    // Same category first, then the newest others.
    db.select(cardColumns).from(blogPosts).leftJoin(blogCategories, eq(blogCategories.id, blogPosts.categoryId))
      .where(and(live(), ne(blogPosts.id, post.id)))
      .orderBy(sql`(${blogPosts.categoryId} is not distinct from ${post.categoryId}) desc`, desc(blogPosts.publishedAt)).limit(3)
  ])
  const { html, toc } = prepareForReading(post.content)
  return {
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt || summarize(post.content, 180),
    html,
    toc,
    coverImageUrl: post.coverImageUrl,
    coverImageAlt: post.coverImageAlt,
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    readingMinutes: post.readingMinutes,
    authorName: post.authorName,
    category: row.categorySlug ? { slug: row.categorySlug, name: row.categoryName! } : null,
    tags,
    seo: {
      title: post.metaTitle || post.title,
      description: post.metaDescription || post.excerpt || summarize(post.content, 160),
      canonicalUrl: post.canonicalUrl,
      ogImageUrl: post.ogImageUrl || post.coverImageUrl,
      noindex: post.noindex,
      keywords: [post.focusKeyword, ...tags.map(t => t.name)].filter(Boolean)
    },
    related: related.map(toCard)
  }
}

/** Sitemap rows for the blog: the index, live indexable posts, categories with live posts and tags with two or more. */
export async function sitemapBlog(db: Executor) {
  const [posts, categories, tags] = await Promise.all([
    db.select({ slug: blogPosts.slug, updatedAt: blogPosts.updatedAt, coverImageUrl: blogPosts.coverImageUrl, title: blogPosts.title }).from(blogPosts)
      .where(and(live(), eq(blogPosts.noindex, false))).orderBy(desc(blogPosts.publishedAt)),
    db.select({ slug: blogCategories.slug, updatedAt: sql<Date>`max(${blogPosts.updatedAt})` }).from(blogCategories)
      .innerJoin(blogPosts, and(eq(blogPosts.categoryId, blogCategories.id), live())).groupBy(blogCategories.id),
    db.select({ slug: blogTags.slug, updatedAt: sql<Date>`max(${blogPosts.updatedAt})` }).from(blogTags)
      .innerJoin(blogPostTags, eq(blogPostTags.tagId, blogTags.id))
      .innerJoin(blogPosts, and(eq(blogPosts.id, blogPostTags.postId), live())).groupBy(blogTags.id)
      // A tag page with a single article is noindex (BlogListing.vue), so it stays out of the sitemap too.
      .having(sql`count(${blogPosts.id}) >= 2`)
  ])
  const latest = posts.reduce<Date | null>((max, p) => (!max || p.updatedAt > max ? p.updatedAt : max), null)
  const asDate = (value: Date | string) => (value instanceof Date ? value : new Date(value))
  return [
    { path: '/blog', updatedAt: latest, image: null as { url: string, title: string } | null },
    ...posts.map(p => ({ path: `/blog/${p.slug}`, updatedAt: p.updatedAt, image: p.coverImageUrl ? { url: p.coverImageUrl, title: p.title } : null })),
    ...categories.map(c => ({ path: `/blog/kategori/${c.slug}`, updatedAt: asDate(c.updatedAt), image: null })),
    ...tags.map(t => ({ path: `/blog/tag/${t.slug}`, updatedAt: asDate(t.updatedAt), image: null }))
  ]
}

/** The newest live posts for the RSS feed. */
export async function feedPosts(db: Executor, limit = 20) {
  const rows = await db.select(cardColumns).from(blogPosts).leftJoin(blogCategories, eq(blogCategories.id, blogPosts.categoryId))
    .where(live()).orderBy(desc(blogPosts.publishedAt)).limit(limit)
  return rows.map(toCard)
}
