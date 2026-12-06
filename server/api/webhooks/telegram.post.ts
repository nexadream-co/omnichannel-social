import { timingSafeEqual } from 'node:crypto'
import { env } from '../../core/env'
import type { TelegramUpdate } from '../../core/services/telegram'
import { handleTelegramUpdate } from '../../core/telegram'

/**
 * Telegram bot updates. Telegram sends the secret given to setWebhook in this header; anything else is refused.
 * Updates are tiny and linking is one idempotent UPDATE, so they are handled inline and replies go out after the response.
 */
export default defineEventHandler(async (event) => {
  const secret = env().TELEGRAM_WEBHOOK_SECRET
  const given = getRequestHeader(event, 'x-telegram-bot-api-secret-token') ?? ''
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const update = await readBody<TelegramUpdate>(event)
  if (update && typeof update === 'object') await handleTelegramUpdate(requestContext(event), update)
  return { ok: true }
})
