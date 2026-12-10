import { feedPosts } from '../../core/blog/public'
import { env } from '../../core/env'
import { getAllSettings } from '../../core/settings'

const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** RSS 2.0 feed of the newest articles (linked from every blog page). */
export default defineEventHandler(async (event) => {
  const site = env().siteUrl
  const db = requestContext(event).db
  const [posts, settings] = await Promise.all([feedPosts(db), getAllSettings(db)])
  const name = settings['company.name'] || 'Socialz.id'
  setResponseHeader(event, 'content-type', 'application/rss+xml; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'public, max-age=900')
  const items = posts.map(p => [
    '    <item>',
    `      <title>${escape(p.title)}</title>`,
    `      <link>${escape(`${site}/blog/${p.slug}`)}</link>`,
    `      <guid isPermaLink="true">${escape(`${site}/blog/${p.slug}`)}</guid>`,
    p.publishedAt ? `      <pubDate>${p.publishedAt.toUTCString()}</pubDate>` : '',
    p.category ? `      <category>${escape(p.category.name)}</category>` : '',
    `      <description>${escape(p.excerpt)}</description>`,
    p.coverImageUrl ? `      <enclosure url="${escape(p.coverImageUrl)}" type="image/${/\.png$/i.test(p.coverImageUrl) ? 'png' : /\.webp$/i.test(p.coverImageUrl) ? 'webp' : 'jpeg'}" length="0"/>` : '',
    '    </item>'
  ].filter(Boolean).join('\n'))
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>${escape(`Blog ${name}`)}</title>\n    <link>${escape(`${site}/blog`)}</link>\n    <atom:link href="${escape(`${site}/blog/rss.xml`)}" rel="self" type="application/rss+xml"/>\n    <description>${escape(settings['company.tagline'] || `Tips dan panduan dari ${name}`)}</description>\n    <language>id-ID</language>\n${items.join('\n')}\n  </channel>\n</rss>\n`
})
