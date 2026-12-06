import { randomBytes } from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
import type { Database, Executor } from './db/client'
import { socialAccounts } from './db/schema'
import { sniffImageType, stripJpegMetadata } from './images'
import { enqueue } from './jobs/enqueue'
import type { JobHandler } from './jobs/types'
import { safeFetch, SafeFetchError } from './net/safe-fetch'
import { storage } from './services/storage'
import { IMAGE_EXTENSIONS } from '../../shared/utils/uploads'

/** True when the avatar already lives in our own storage (nothing to copy). */
export function isOwnAvatar(url: string | null): boolean {
  if (!url) return true
  const base = storage().publicUrl('')
  return Boolean(base) && url.startsWith(base)
}

/** Queues a copy of each platform avatar that is still the platform's own URL (accounts without a photo are skipped). */
export async function enqueueAvatarMirror(db: Executor, workspaceId: string, accountIds: string[]) {
  if (!accountIds.length) return
  const rows = await db.select({ id: socialAccounts.id, avatarUrl: socialAccounts.avatarUrl }).from(socialAccounts)
    .where(and(eq(socialAccounts.workspaceId, workspaceId), inArray(socialAccounts.id, accountIds)))
  for (const row of rows) {
    if (isOwnAvatar(row.avatarUrl)) continue
    await enqueue(db, 'accounts.avatar', { socialAccountId: row.id, workspaceId }, { singletonKey: `avatar:${row.id}` })
  }
}

/**
 * accounts.avatar: copies a social account's profile photo into our storage. Platform photo URLs are signed and
 * expire within weeks (Instagram's `oe=` parameter), so a stored platform URL turns into a broken image in the
 * sidebar, the composer and post previews. A photo the platform no longer serves is cleared, and the UI shows the
 * account's initial instead. Safe to run twice: it only writes when the row still holds the URL it read.
 */
export const avatarMirrorJob: JobHandler = async (job, ctx) => {
  const db = ctx.db as Database
  const id = String(job.payload.socialAccountId)
  const [row] = await db.select({ id: socialAccounts.id, workspaceId: socialAccounts.workspaceId, avatarUrl: socialAccounts.avatarUrl }).from(socialAccounts).where(eq(socialAccounts.id, id)).limit(1)
  if (!row?.avatarUrl || isOwnAvatar(row.avatarUrl)) return
  let next: string | null
  try {
    const image = await safeFetch(row.avatarUrl, { maxBytes: 2 * 1024 * 1024, accept: 'image/*' })
    const type = sniffImageType(image.body)
    if (!type) {
      next = null
    } else {
      const body = type === 'image/jpeg' ? stripJpegMetadata(image.body) : image.body
      const key = `w/${row.workspaceId}/avatars/${row.id}-${randomBytes(4).toString('hex')}.${IMAGE_EXTENSIONS[type]}`
      next = (await storage().upload({ key, body, contentType: type, cacheControl: 'public, max-age=31536000, immutable' })).url
    }
  } catch (error) {
    // An expired or removed photo answers 403/404: clear it. Network trouble retries (the queue's attempts).
    if (!(error instanceof SafeFetchError && error.reason === 'http')) throw error
    next = null
  }
  await db.update(socialAccounts).set({ avatarUrl: next, updatedAt: new Date() })
    .where(and(eq(socialAccounts.id, row.id), eq(socialAccounts.avatarUrl, row.avatarUrl)))
  ctx.log.info('accounts.avatar_mirrored', { socialAccountId: row.id, kept: Boolean(next) })
}
