import { describe, expect, it } from 'vitest'
import { markdownToHtml, prepareForReading, readingMinutes, sanitizeBlogHtml, slugify, summarize } from '../../server/core/blog/html'
import { autoPublishEta, blogSeoChecks } from '../../shared/utils/blog'

const SITE = 'https://socialz.id'

describe('blog html', () => {
  it('strips scripts, handlers and iframes, and demotes H1 to H2', () => {
    const html = sanitizeBlogHtml('<h1>Judul</h1><p onclick="x()">Hai<script>alert(1)</script></p><iframe src="https://evil"></iframe><img src="javascript:alert(1)"><img src="https://cdn.x/a.jpg" alt="A" onerror="x()">', SITE)
    expect(html).toBe('<h2>Judul</h2><p>Hai</p><img src="https://cdn.x/a.jpg" alt="A" />')
  })
  it('opens other sites in a new tab and keeps our own links plain', () => {
    expect(sanitizeBlogHtml('<a href="https://shopee.co.id/x" target="_self">s</a><a href="https://socialz.id/harga">h</a><a href="/blog/x">b</a>', SITE))
      .toBe('<a href="https://shopee.co.id/x" target="_blank" rel="noopener">s</a><a href="https://socialz.id/harga">h</a><a href="/blog/x">b</a>')
  })
  it('turns markdown into the same blocks', () => {
    const html = sanitizeBlogHtml(markdownToHtml('# Satu\n\nTeks **tebal**.\n\n- a\n- b\n\n![alt](https://cdn.x/i.png)'), SITE)
    expect(html).toContain('<h2>Satu</h2>')
    expect(html).toContain('<strong>tebal</strong>')
    expect(html).toContain('<li>a</li>')
    expect(html).toContain('<img src="https://cdn.x/i.png" alt="alt" />')
  })
  it('adds unique heading anchors, a table of contents and lazy images when read', () => {
    const { html, toc } = prepareForReading('<h2>Mulai</h2><p>x</p><h3>Langkah <em>1</em></h3><h2>Mulai</h2><img src="https://x/a.jpg" />')
    expect(toc).toEqual([{ id: 'mulai', text: 'Mulai', level: 2 }, { id: 'langkah-1', text: 'Langkah 1', level: 3 }, { id: 'mulai-2', text: 'Mulai', level: 2 }])
    expect(html).toContain('<h3 id="langkah-1">Langkah <em>1</em></h3>')
    expect(html).toContain('<img loading="lazy" decoding="async" src=')
  })
  it('slugs, summaries and reading time', () => {
    expect(slugify('Cara Jualan Affiliate di Shopee: Panduan 2027!')).toBe('cara-jualan-affiliate-di-shopee-panduan-2027')
    expect(slugify('Kafé & Résumé')).toBe('kafe-resume')
    expect(summarize('<p>Satu dua tiga empat lima enam tujuh</p>', 20)).toBe('Satu dua tiga empat…')
    expect(readingMinutes(`<p>${'kata '.repeat(450)}</p>`)).toBe(2)
    expect(readingMinutes('')).toBe(1)
  })
})

describe('blog helpers', () => {
  it('estimates auto-publish at the next 08:00 WIB, one per day', () => {
    // 07:30 WIB → today 08:00 WIB (01:00 UTC); 09:00 WIB → tomorrow.
    expect(autoPublishEta(1, new Date('2026-12-10T00:30:00Z')).toISOString()).toBe('2026-12-10T01:00:00.000Z')
    expect(autoPublishEta(1, new Date('2026-12-10T02:00:00Z')).toISOString()).toBe('2026-12-11T01:00:00.000Z')
    expect(autoPublishEta(3, new Date('2026-12-10T02:00:00Z')).toISOString()).toBe('2026-12-13T01:00:00.000Z')
  })
  it('checks the focus keyword and image alt text', () => {
    const checks = blogSeoChecks({
      title: 'Cara jualan affiliate untuk pemula di Shopee', slug: 'cara-jualan-affiliate', metaTitle: '', metaDescription: '',
      focusKeyword: 'Jualan Affiliate', contentHtml: '<p>Belajar jualan affiliate itu mudah.</p><img src="x">', coverImageUrl: '', coverImageAlt: ''
    })
    const ok = Object.fromEntries(checks.map(c => [c.key, c.ok]))
    expect(ok).toMatchObject({ kwTitle: true, kwSlug: true, kwIntro: true, kwDescription: false, imageAlt: false, headings: false })
  })
})
