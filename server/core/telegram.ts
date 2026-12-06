import { randomBytes } from 'node:crypto'
import { and, eq, gt } from 'drizzle-orm'
import type { CoreContext, WorkspaceContext } from './context'
import type { Database, Executor } from './db/client'
import { userTelegram } from './db/schema'
import { env } from './env'
import { appError } from './errors'
import { enqueue } from './jobs/enqueue'
import type { JobHandler } from './jobs/types'
import { sendTelegramMessage, startToken, telegramEnabled, telegramStartLink, TelegramSendError, type TelegramUpdate } from './services/telegram'

/**
 * Telegram alerts: a creator links their own Telegram chat once (Pengaturan → Notifikasi), and warning and error
 * notifications (post gagal, akun perlu disambungkan ulang, link mati…) also arrive there. Linking is per person,
 * not per workspace: the bot opens with `/start <token>`, the token lives 30 minutes and is used once.
 */
const TOKEN_TTL_MS = 30 * 60 * 1000

export interface TelegramStatus { available: boolean, linked: boolean, username: string | null }

function requireUser(ctx: WorkspaceContext): string {
  if (!ctx.userId) throw appError(403, 'Masuk dulu untuk mengatur Telegram.', 'FORBIDDEN')
  return ctx.userId
}

export async function getTelegramStatus(ctx: WorkspaceContext): Promise<TelegramStatus> {
  if (!telegramEnabled()) return { available: false, linked: false, username: null }
  const [row] = await ctx.db.select({ chatId: userTelegram.chatId, username: userTelegram.username })
    .from(userTelegram).where(eq(userTelegram.userId, requireUser(ctx))).limit(1)
  return { available: true, linked: Boolean(row?.chatId), username: row?.username ?? null }
}

/** A fresh one-time link that opens the bot; the chat is linked when the creator taps Start. */
export async function createTelegramLink(ctx: WorkspaceContext): Promise<{ url: string }> {
  if (!telegramEnabled()) throw appError(404, 'Notifikasi Telegram belum tersedia.', 'NOT_FOUND')
  const userId = requireUser(ctx)
  const token = randomBytes(18).toString('base64url')
  const expires = new Date(Date.now() + TOKEN_TTL_MS)
  await ctx.db.insert(userTelegram).values({ userId, linkToken: token, linkTokenExpiresAt: expires })
    .onConflictDoUpdate({ target: userTelegram.userId, set: { linkToken: token, linkTokenExpiresAt: expires, updatedAt: new Date() } })
  return { url: telegramStartLink(token) }
}

export async function disconnectTelegram(ctx: WorkspaceContext): Promise<TelegramStatus> {
  const userId = requireUser(ctx)
  await ctx.db.delete(userTelegram).where(eq(userTelegram.userId, userId))
  return { available: telegramEnabled(), linked: false, username: null }
}

/**
 * One bot update (the webhook has already checked the secret header). `/start <token>` links the chat, `/stop`
 * unlinks it. Linking is one conditional UPDATE, so a redelivered update is harmless.
 */
export async function handleTelegramUpdate(ctx: CoreContext, update: TelegramUpdate): Promise<void> {
  const message = update.message
  if (!message || message.chat.type !== 'private') return
  const chatId = String(message.chat.id)
  const db = ctx.db as Database
  const site = env().siteUrl
  const token = startToken(update)
  if (token) {
    const linked = await db.update(userTelegram)
      .set({ chatId, username: message.from?.username ?? message.from?.first_name ?? null, linkedAt: new Date(), linkToken: null, linkTokenExpiresAt: null, updatedAt: new Date() })
      .where(and(eq(userTelegram.linkToken, token), gt(userTelegram.linkTokenExpiresAt, new Date())))
      .returning({ userId: userTelegram.userId })
    ctx.defer(sendTelegramMessage(chatId, linked.length
      ? 'Tersambung! Kabar penting dari Socialz (postingan gagal, akun perlu disambungkan ulang, link produk mati) sekarang juga masuk ke sini. Ketik /stop untuk berhenti.'
      : 'Link ini sudah kedaluwarsa. Buka Pengaturan → Notifikasi di Socialz, lalu ketuk "Sambungkan Telegram" sekali lagi.', { text: 'Buka Socialz', url: `${site}/app/settings` }).catch(error => ctx.log.warn('telegram.reply_failed', { error })))
    return
  }
  if (/^\/stop\b/.test(message.text?.trim() ?? '')) {
    await db.delete(userTelegram).where(eq(userTelegram.chatId, chatId))
    ctx.defer(sendTelegramMessage(chatId, 'Oke, notifikasi Telegram dimatikan. Kamu bisa menyambungkan lagi kapan saja dari Pengaturan.').catch(() => undefined))
    return
  }
  ctx.defer(sendTelegramMessage(chatId, 'Halo! Untuk menerima notifikasi, buka Pengaturan → Notifikasi di Socialz lalu ketuk "Sambungkan Telegram".', { text: 'Buka Socialz', url: `${site}/app/settings` }).catch(() => undefined))
}

/** Queues a Telegram copy of a bell notification when the person has linked a chat. Never throws. */
export async function queueTelegramAlert(ctx: Pick<CoreContext, 'db' | 'log'>, userId: string, alert: { title: string, body: string, actionUrl: string | null }) {
  if (!telegramEnabled()) return
  try {
    const db = ctx.db as Executor
    const [row] = await db.select({ chatId: userTelegram.chatId }).from(userTelegram).where(eq(userTelegram.userId, userId)).limit(1)
    if (!row?.chatId) return
    await enqueue(db, 'telegram.send', { userId, ...alert })
  } catch (error) {
    ctx.log.warn('telegram.queue_failed', { error })
  }
}

/** telegram.send: delivers one alert. A chat that blocked the bot is unlinked instead of retried. */
export const telegramSendJob: JobHandler = async (job, ctx) => {
  const db = ctx.db as Database
  const userId = String(job.payload.userId)
  const [row] = await db.select({ chatId: userTelegram.chatId }).from(userTelegram).where(eq(userTelegram.userId, userId)).limit(1)
  if (!row?.chatId || !telegramEnabled()) return
  const actionUrl = typeof job.payload.actionUrl === 'string' && job.payload.actionUrl ? job.payload.actionUrl : null
  const link = actionUrl ? (actionUrl.startsWith('http') ? actionUrl : `${env().siteUrl}${actionUrl}`) : null
  const text = [String(job.payload.title ?? ''), String(job.payload.body ?? '')].filter(Boolean).join('\n\n')
  try {
    await sendTelegramMessage(row.chatId, text, link ? { text: 'Buka di Socialz', url: link } : undefined)
  } catch (error) {
    if (error instanceof TelegramSendError && error.blocked) {
      await db.update(userTelegram).set({ chatId: null, linkedAt: null, updatedAt: new Date() }).where(and(eq(userTelegram.userId, userId), eq(userTelegram.chatId, row.chatId)))
      ctx.log.info('telegram.unlinked_blocked', { userId })
      return
    }
    throw error
  }
}
