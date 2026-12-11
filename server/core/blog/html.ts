import { marked } from 'marked'
import sanitizeHtml from 'sanitize-html'

/**
 * Blog HTML helpers. Everything that reaches the public site passes `sanitizeBlogHtml` on save: no scripts, styles,
 * iframes or event handlers. H1 is the post title, so an H1 inside the body becomes an H2.
 */
export function sanitizeBlogHtml(html: string, siteUrl: string): string {
  const siteHost = safeHost(siteUrl)
  return sanitizeHtml(html, {
    allowedTags: ['h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'mark', 'a', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'figure', 'figcaption'],
    allowedAttributes: { a: ['href', 'target', 'rel', 'title'], img: ['src', 'alt', 'title', 'width', 'height'], th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'] },
    allowedSchemes: ['https', 'http', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['https', 'http'] },
    allowProtocolRelative: false,
    transformTags: {
      h1: 'h2',
      h5: 'h4',
      h6: 'h4',
      a: (tagName, attribs) => {
        const href = attribs.href ?? ''
        const host = safeHost(href)
        // Links to our own site stay plain (internal links help SEO); other sites open in a new tab.
        if (!host || host === siteHost) return { tagName, attribs: { href, ...(attribs.title ? { title: attribs.title } : {}) } }
        return { tagName, attribs: { href, target: '_blank', rel: 'noopener', ...(attribs.title ? { title: attribs.title } : {}) } }
      }
    },
    exclusiveFilter: frame => frame.tag === 'img' && !frame.attribs.src
  }).trim()
}

/** Markdown (GitHub flavour) to HTML. The result still goes through `sanitizeBlogHtml`. */
export function markdownToHtml(markdown: string): string {
  return marked.parse(markdown, { gfm: true, breaks: false, async: false })
}

export function htmlToText(html: string): string {
  return sanitizeHtml(html.replace(/<\/(p|h[1-6]|li|blockquote|pre|tr|figcaption)>/gi, '$& '), { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'')
    .replace(/\s+/g, ' ').trim()
}

export function countWords(html: string): number {
  const text = htmlToText(html)
  return text ? text.split(' ').length : 0
}

/** About 200 words a minute (Indonesian readers on a phone), at least one minute. */
export function readingMinutes(html: string): number {
  return Math.max(1, Math.round(countWords(html) / 200))
}

/** A summary for cards and the meta description when the writer left one out: whole words, at most `max` characters. */
export function summarize(html: string, max = 160): string {
  const text = htmlToText(html)
  if (text.length <= max) return text
  // One character past the room left for "…": a space there means the last word fits whole.
  const cut = text.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), Math.floor(max * 0.6))).replace(/[\s,.;:–-]+$/, '')}…`
}

export function slugify(value: string, maxLength = 80): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, maxLength).replace(/-+$/, '')
}

export interface TocEntry { id: string, text: string, level: 2 | 3 }

/**
 * Anchors for H2 / H3 (table of contents and links to a section), added when a post is read so stored HTML stays
 * free of generated ids. Images get lazy loading at the same time.
 */
export function prepareForReading(html: string): { html: string, toc: TocEntry[] } {
  const toc: TocEntry[] = []
  const used = new Set<string>()
  const withIds = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_match, level: string, inner: string) => {
    const text = htmlToText(inner)
    let id = slugify(text, 60) || 'bagian'
    for (let n = 2; used.has(id); n++) id = `${slugify(text, 60) || 'bagian'}-${n}`
    used.add(id)
    toc.push({ id, text, level: Number(level) as 2 | 3 })
    return `<h${level} id="${id}">${inner}</h${level}>`
  })
  return { html: withIds.replace(/<img /g, '<img loading="lazy" decoding="async" '), toc }
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).host
  } catch {
    return null
  }
}
