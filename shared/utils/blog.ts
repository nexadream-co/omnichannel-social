/** Blog helpers shared by the admin editor and tests. */

export const BLOG_AUTOPUBLISH_HOUR_WIB = 8
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

/**
 * When the draft at `position` in the auto-publish queue (1 = next) is expected to go live: one draft a day at
 * 08:00 WIB. An estimate: posts added, removed or published by hand change the order.
 */
export function autoPublishEta(position: number, now: Date = new Date()): Date {
  const wib = new Date(now.getTime() + WIB_OFFSET_MS)
  const todaySlot = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate(), BLOG_AUTOPUBLISH_HOUR_WIB) - WIB_OFFSET_MS
  const first = todaySlot > now.getTime() ? todaySlot : todaySlot + 86_400_000
  return new Date(first + (Math.max(1, position) - 1) * 86_400_000)
}

export interface SeoCheck { key: string, label: string, ok: boolean }

/** A short, rule-based SEO checklist for the editor (no AI). Every check explains itself in its label. */
export function blogSeoChecks(input: { title: string, slug: string, metaTitle: string, metaDescription: string, focusKeyword: string, contentHtml: string, coverImageUrl: string, coverImageAlt: string }): SeoCheck[] {
  const keyword = input.focusKeyword.trim().toLowerCase()
  const text = input.contentHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  const words = text ? text.split(' ').length : 0
  const firstParagraph = (/<p>([\s\S]*?)<\/p>/.exec(input.contentHtml)?.[1] ?? '').replace(/<[^>]+>/g, ' ').toLowerCase()
  const seoTitle = (input.metaTitle || input.title).trim()
  const imagesWithoutAlt = [...input.contentHtml.matchAll(/<img\b[^>]*>/g)].filter(m => !/\balt="[^"]+"/.test(m[0])).length
  const slugWords = keyword.normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const checks: SeoCheck[] = [
    { key: 'titleLength', label: `Judul SEO ${seoTitle.length} karakter (ideal 30–60)`, ok: seoTitle.length >= 30 && seoTitle.length <= 60 },
    { key: 'description', label: input.metaDescription ? `Deskripsi SEO ${input.metaDescription.length} karakter (ideal 120–160)` : 'Deskripsi SEO belum diisi', ok: input.metaDescription.length >= 120 && input.metaDescription.length <= 160 },
    { key: 'length', label: `Isi ${words} kata (minimal 300)`, ok: words >= 300 },
    { key: 'headings', label: 'Ada judul bagian (H2) untuk membagi isi', ok: /<h2[\s>]/.test(input.contentHtml) },
    { key: 'cover', label: input.coverImageUrl && !input.coverImageAlt ? 'Gambar unggulan belum punya teks alternatif' : 'Ada gambar unggulan', ok: Boolean(input.coverImageUrl && input.coverImageAlt) },
    { key: 'imageAlt', label: imagesWithoutAlt ? `${imagesWithoutAlt} gambar belum punya teks alternatif` : 'Semua gambar punya teks alternatif', ok: imagesWithoutAlt === 0 }
  ]
  if (keyword) {
    checks.unshift(
      { key: 'kwTitle', label: 'Kata kunci ada di judul SEO', ok: seoTitle.toLowerCase().includes(keyword) },
      { key: 'kwDescription', label: 'Kata kunci ada di deskripsi SEO', ok: input.metaDescription.toLowerCase().includes(keyword) },
      { key: 'kwSlug', label: 'Kata kunci ada di alamat artikel', ok: Boolean(slugWords) && input.slug.includes(slugWords) },
      { key: 'kwIntro', label: 'Kata kunci muncul di paragraf pertama', ok: firstParagraph.includes(keyword) }
    )
  }
  return checks
}
