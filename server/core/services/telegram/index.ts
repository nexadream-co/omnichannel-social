import { env } from '../../env'

/**
 * Telegram Bot API adapter: the only file that knows Telegram's URLs and payload shapes (rule 8).
 * Fake mode (ADAPTER_MODE=fake) logs instead of sending.
 */
export interface TelegramButton { text: string, url: string }

export function telegramEnabled(): boolean {
  const e = env()
  return Boolean(e.TELEGRAM_BOT_TOKEN && e.TELEGRAM_BOT_USERNAME)
}

/** t.me deep link that opens the bot with `/start <token>`. */
export function telegramStartLink(token: string): string {
  return `https://t.me/${env().TELEGRAM_BOT_USERNAME.replace(/^@/, '')}?start=${encodeURIComponent(token)}`
}

export class TelegramSendError extends Error {
  constructor(message: string, readonly status: number, readonly blocked: boolean) {
    super(message)
  }
}

/** Plain text (no parse mode, so user content never breaks formatting), with an optional single link button. */
export async function sendTelegramMessage(chatId: string, text: string, button?: TelegramButton): Promise<void> {
  const e = env()
  if (e.ADAPTER_MODE === 'fake') return
  const response = await fetch(`https://api.telegram.org/bot${e.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(8_000),
    body: JSON.stringify({
      chat_id: chatId,
      text: text.slice(0, 4000),
      link_preview_options: { is_disabled: true },
      ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {})
    })
  })
  if (response.ok) return
  const detail = await response.text().catch(() => '')
  // 403: the user blocked the bot or deleted the chat; nothing will reach them until they link again.
  throw new TelegramSendError(`Telegram ${response.status}: ${detail.slice(0, 200)}`, response.status, response.status === 403)
}

/** Shape of the parts of an incoming update we read. */
export interface TelegramUpdate {
  update_id: number
  message?: { text?: string, chat: { id: number, type: string }, from?: { username?: string, first_name?: string } }
}

/** `/start <token>` → token, else null. */
export function startToken(update: TelegramUpdate): string | null {
  const text = update.message?.text?.trim() ?? ''
  const match = /^\/start(?:@\w+)?\s+([\w-]{16,64})$/.exec(text)
  return match?.[1] ?? null
}
