import { z } from 'zod'
import { MERCHANT_META } from '../../shared/utils/links'
import { assertAbility, type WorkspaceContext } from './context'
import { getLink } from './links/service'
import { assertRateLimit } from './rate-limit'
import { captionWriterEnabled, writeCaptions, type CaptionBrief } from './services/captions'

/**
 * "Bantu tulis caption": three caption ideas for a product, written by the language model when one is configured,
 * otherwise from patterns that read naturally in Bahasa. Either way the creator picks one and edits it in the composer.
 */
export const captionIdeasSchema = z.object({
  linkId: z.string().max(64).optional(),
  product: z.string().trim().max(200).optional(),
  platform: z.string().max(20).optional(),
  tone: z.enum(['santai', 'jujur', 'promo']).default('santai'),
  notes: z.string().trim().max(300).optional()
})

export async function captionIdeas(ctx: WorkspaceContext, input: z.infer<typeof captionIdeasSchema>) {
  assertAbility(ctx, 'posts.write')
  await assertRateLimit('caption:ideas', ctx.workspaceId, 40, 3_600_000, ctx.db)
  const link = input.linkId ? await getLink(ctx, input.linkId) : null
  const product = link?.title ?? input.product ?? ''
  const brief: CaptionBrief = {
    product: product || 'produk favoritku',
    price: link?.priceIdr ? `Rp${link.priceIdr.toLocaleString('id-ID')}` : null,
    merchant: link ? MERCHANT_META[link.merchant].label : null,
    link: link?.shortUrl ?? null,
    platform: input.platform ?? null,
    tone: input.tone,
    notes: input.notes ?? null
  }
  if (captionWriterEnabled()) {
    try {
      const written = await writeCaptions(brief)
      if (written?.length) return { captions: written, source: 'ai' as const }
    } catch (error) {
      ctx.log.warn('captions.writer_failed', { error })
    }
  }
  return { captions: patternCaptions(brief), source: 'pattern' as const }
}

function hashtags(product: string, merchant: string | null): string {
  const words = product.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(word => word.length > 3).slice(0, 2)
  const tags = [...words.map(word => `#${word}`), merchant ? `#racun${merchant.toLowerCase().replace(/[^a-z]/g, '')}` : '#racunbelanja', '#rekomendasi', '#reviewjujur']
  return [...new Set(tags)].slice(0, 5).join(' ')
}

/** Three tones of the same idea; the price and link lines appear only when known. */
export function patternCaptions(brief: CaptionBrief): string[] {
  const { product, price, link } = brief
  const tags = hashtags(product, brief.merchant)
  const priceLine = price ? `Harganya cuma ${price}.` : ''
  const linkLine = link ? `Link-nya di sini 👉 ${link}` : 'Link-nya ada di bio ya 👆'
  const join = (...lines: string[]) => lines.filter(Boolean).join('\n')
  return [
    join(`Jujur awalnya ragu beli ${product}, tapi ternyata kepake banget tiap hari.`, priceLine, '', linkLine, '', tags),
    join(`Review singkat ${product}:`, '✔️ Kualitasnya sesuai harapan', '✔️ Gampang dipakai', priceLine && `✔️ ${priceLine}`, '', `Tips: cek ulasan pembeli lain dulu sebelum checkout.`, linkLine, '', tags),
    join(`Yang nanya ${product} kemarin, ini dia! 🙌`, priceLine, `Simpan postingan ini biar nggak lupa.`, '', linkLine, '', tags)
  ]
}
