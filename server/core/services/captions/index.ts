import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { env } from '../../env'

/**
 * Caption writer adapter: the only file that knows the language-model provider (rule 8).
 * Without ANTHROPIC_API_KEY (or in fake adapter mode) `writeCaptions` returns null and the caller uses patterns.
 */
export interface CaptionBrief {
  product: string
  price: string | null
  merchant: string | null
  link: string | null
  platform: string | null
  tone: 'santai' | 'jujur' | 'promo'
  notes: string | null
}

const Output = z.object({ captions: z.array(z.string()).min(1).max(3) })

const SYSTEM = [
  'You write social media captions in Bahasa Indonesia for Indonesian affiliate creators who recommend products they bought.',
  'Write three different captions: one personal story, one honest short review with a tip, one short call to action.',
  'Each caption: 2 to 5 short lines, casual everyday Bahasa (aku/kamu), at most 2 emoji, 3 to 5 relevant hashtags on the last line.',
  'If a link is given, put it on its own line before the hashtags. Never invent discounts, prices, stock levels or claims the brief does not give.',
  'Keep each caption under 600 characters.'
].join(' ')

let client: Anthropic | null = null

export function captionWriterEnabled(): boolean {
  const e = env()
  return Boolean(e.ANTHROPIC_API_KEY) && e.ADAPTER_MODE !== 'fake'
}

export async function writeCaptions(brief: CaptionBrief): Promise<string[] | null> {
  if (!captionWriterEnabled()) return null
  client ??= new Anthropic({ apiKey: env().ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 1 })
  const lines = [
    `Product: ${brief.product}`,
    brief.merchant && `Shop: ${brief.merchant}`,
    brief.price && `Price: ${brief.price}`,
    brief.link && `Link: ${brief.link}`,
    brief.platform && `Platform: ${brief.platform}`,
    `Tone: ${brief.tone}`,
    brief.notes && `Creator's notes: ${brief.notes}`
  ].filter(Boolean)
  const response = await client.beta.messages.parse({
    model: env().CAPTION_MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: zodOutputFormat(Output) },
    system: SYSTEM,
    messages: [{ role: 'user', content: lines.join('\n') }]
  })
  if (response.stop_reason === 'refusal' || !response.parsed_output) return null
  return response.parsed_output.captions.map(caption => caption.trim()).filter(Boolean).slice(0, 3)
}
