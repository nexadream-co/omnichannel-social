import { boolean, index, integer, pgEnum, pgTable, primaryKey, text } from 'drizzle-orm/pg-core'
import { createdAt, id, tstz, updatedAt } from './_shared'
import { staffApiKeys, staffUsers } from './staff'

/**
 * Public blog on the main domain (/blog), written by staff in /admin/blog or by an agent through a staff API key.
 * Platform-wide content, not workspace-owned. `content` is sanitized HTML (server/core/blog/html.ts).
 */
export const blogPostStatus = pgEnum('blog_post_status', ['draft', 'published'])

export const blogCategories = pgTable('blog_categories', {
  id: id(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  metaTitle: text(), metaDescription: text(),
  order: integer().notNull().default(0),
  createdAt: createdAt(), updatedAt: updatedAt()
}, t => [index().on(t.order)])

export const blogTags = pgTable('blog_tags', {
  id: id(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  createdAt: createdAt(), updatedAt: updatedAt()
})

export const blogPosts = pgTable('blog_posts', {
  id: id(),
  slug: text().notNull().unique(),
  title: text().notNull(),
  excerpt: text(),
  content: text().notNull().default(''),
  coverImageUrl: text(), coverImageAlt: text(),
  categoryId: text().references(() => blogCategories.id, { onDelete: 'set null' }),
  status: blogPostStatus().notNull().default('draft'),
  /** First publish time; kept when a post goes back to draft and is published again. */
  publishedAt: tstz(),
  /** Drafts join the daily `blog.autopublish` queue (oldest first) unless held back. */
  autoPublish: boolean().notNull().default(true),
  /** The `blog.autopublish` slot that published this post: a retried job sees it and never publishes a second one. */
  autoPublishedSlot: tstz(),
  authorName: text(),
  authorStaffId: text().references(() => staffUsers.id, { onDelete: 'set null' }),
  apiKeyId: text().references(() => staffApiKeys.id, { onDelete: 'set null' }),
  // SEO
  metaTitle: text(), metaDescription: text(),
  focusKeyword: text(),
  canonicalUrl: text(),
  ogImageUrl: text(),
  noindex: boolean().notNull().default(false),
  readingMinutes: integer().notNull().default(1),
  createdAt: createdAt(), updatedAt: updatedAt()
}, t => [index().on(t.status, t.publishedAt), index().on(t.status, t.autoPublish, t.createdAt), index().on(t.categoryId)])

export const blogPostTags = pgTable('blog_post_tags', {
  postId: text().notNull().references(() => blogPosts.id, { onDelete: 'cascade' }),
  tagId: text().notNull().references(() => blogTags.id, { onDelete: 'cascade' })
}, t => [primaryKey({ columns: [t.postId, t.tagId] }), index().on(t.tagId)])
