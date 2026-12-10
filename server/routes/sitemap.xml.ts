import { sitemapBlog } from '../core/blog/public'
import { env } from '../core/env'
import { sitemapPages } from '../core/public-site'

const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Main domain only; Etalase pages are not listed (docs/blueprint/14 §6). */
export default defineEventHandler(async (event) => {
  const site = env().siteUrl
  const db = requestContext(event).db
  const [pages, blog] = await Promise.all([sitemapPages(db), sitemapBlog(db)])
  const urls = [
    { path: '/', updatedAt: null }, { path: '/harga', updatedAt: null }, { path: '/hapus-akun', updatedAt: null },
    ...pages
  ]
  setResponseHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'public, max-age=3600')
  const lastmod = (date: Date | null) => (date ? `<lastmod>${date.toISOString().slice(0, 10)}</lastmod>` : '')
  // Each page lists both language versions (and x-default = Bahasa), as Google asks for hreflang in sitemaps.
  const alternates = (path: string) => {
    const id = site + path
    const en = `${site}/en${path === '/' ? '' : path}`
    return `<xhtml:link rel="alternate" hreflang="id" href="${escape(id)}"/><xhtml:link rel="alternate" hreflang="en" href="${escape(en)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${escape(id)}"/>`
  }
  // Blog articles are written in Bahasa only: one URL each, with the cover image for image search.
  const image = (img: { url: string, title: string } | null) => (img ? `<image:image><image:loc>${escape(img.url)}</image:loc><image:title>${escape(img.title)}</image:title></image:image>` : '')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${[
    ...urls.map(u => `  <url><loc>${escape(site + u.path)}</loc>${lastmod(u.updatedAt)}${alternates(u.path)}</url>`),
    ...blog.map(u => `  <url><loc>${escape(site + u.path)}</loc>${lastmod(u.updatedAt)}${image(u.image)}</url>`)
  ].join('\n')}\n</urlset>\n`
})
