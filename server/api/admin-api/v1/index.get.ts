import { API_KEY_SCOPES } from '../../../../shared/utils/api-keys'

/** Who am I, and a short map of what this key can call. Agents read this first. */
export default defineEventHandler(async (event) => {
  const ctx = await requireApiKey(event)
  return {
    key: { id: ctx.apiKeyId, name: ctx.staffName, scopes: [...ctx.permissions] },
    availableScopes: API_KEY_SCOPES,
    endpoints: [
      'GET    /api/admin-api/v1/blog/posts?status=draft|published&search=&categoryId=&tag=&page=&limit=',
      'POST   /api/admin-api/v1/blog/posts  { title, content, contentFormat: "html"|"markdown", excerpt, slug, category, tags[], coverImageUrl, coverImageAlt, status: "draft"|"published", publishedAt, autoPublish, authorName, metaTitle, metaDescription, focusKeyword, canonicalUrl, ogImageUrl, noindex }',
      'GET    /api/admin-api/v1/blog/posts/:idOrSlug',
      'PATCH  /api/admin-api/v1/blog/posts/:idOrSlug  (any POST field)',
      'DELETE /api/admin-api/v1/blog/posts/:idOrSlug',
      'GET    /api/admin-api/v1/blog/categories',
      'POST   /api/admin-api/v1/blog/categories  { name, slug, description, metaTitle, metaDescription, order }',
      'GET    /api/admin-api/v1/blog/tags?search=',
      'POST   /api/admin-api/v1/uploads  multipart "file" or JSON { url } → { url }'
    ],
    notes: 'New posts are drafts unless status is "published". One queued draft (oldest first, autoPublish true) is published every day at 08:00 WIB.'
  }
})
