import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { API_KEY_PREFIX, API_KEY_SCOPES } from '../../shared/utils/api-keys'
import { recordAudit } from './audit'
import { assertPermission, type CoreContext, type StaffContext } from './context'
import { staffApiKeys, staffUsers } from './db/schema'
import { appError } from './errors'
import { consumeRateLimit } from './rate-limit'

/** Requests a minute per key: enough for an agent writing articles, low enough to stop a runaway loop. */
export const API_KEY_RATE_LIMIT_PER_MINUTE = 120

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex')
}

export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter.').max(80),
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1, 'Pilih minimal satu akses.'),
  /** Empty = never expires. */
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional()
})

const audit = (ctx: StaffContext, action: string, id: string, metadata?: Record<string, unknown>) =>
  recordAudit(ctx, { audience: 'staff', action, actorId: ctx.staffUserId, actorName: ctx.staffName, impersonatorId: ctx.impersonatorId, targetType: 'api_key', targetId: id, metadata })

function assertBrowserSession(ctx: StaffContext) {
  if (ctx.apiKeyId) throw appError(403, 'Kunci API hanya bisa dikelola dari halaman admin.', 'FORBIDDEN')
  if (ctx.impersonatorId) throw appError(403, 'Tindakan ini tidak bisa dilakukan saat menyamar sebagai pengguna.', 'FORBIDDEN')
}

export async function listApiKeys(ctx: StaffContext) {
  assertPermission(ctx, 'api-keys.read')
  const items = await ctx.db.select({
    id: staffApiKeys.id, name: staffApiKeys.name, prefix: staffApiKeys.prefix, scopes: staffApiKeys.scopes,
    createdByName: staffApiKeys.createdByName, expiresAt: staffApiKeys.expiresAt, lastUsedAt: staffApiKeys.lastUsedAt,
    lastUsedIp: staffApiKeys.lastUsedIp, revokedAt: staffApiKeys.revokedAt, createdAt: staffApiKeys.createdAt
  }).from(staffApiKeys).orderBy(sql`${staffApiKeys.revokedAt} is not null`, desc(staffApiKeys.createdAt))
  return { items }
}

/** The full key is returned here once and never again: only its hash is stored. */
export async function createApiKey(ctx: StaffContext, input: z.infer<typeof apiKeyCreateSchema>) {
  assertPermission(ctx, 'api-keys.write')
  assertBrowserSession(ctx)
  const scopes = [...new Set(input.scopes)]
  // A key never does more than the person who made it.
  for (const scope of scopes) assertPermission(ctx, scope)
  const key = `${API_KEY_PREFIX}${randomBytes(30).toString('base64url')}`
  const [row] = await ctx.db.insert(staffApiKeys).values({
    name: input.name,
    prefix: key.slice(0, API_KEY_PREFIX.length + 6),
    keyHash: hashApiKey(key),
    scopes,
    createdByStaffId: ctx.staffUserId,
    createdByName: ctx.staffName,
    expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null
  }).returning({ id: staffApiKeys.id, prefix: staffApiKeys.prefix, expiresAt: staffApiKeys.expiresAt })
  await audit(ctx, 'api_key.create', row!.id, { name: input.name, scopes })
  return { ...row!, key }
}

export async function revokeApiKey(ctx: StaffContext, id: string) {
  assertPermission(ctx, 'api-keys.write')
  assertBrowserSession(ctx)
  const [row] = await ctx.db.update(staffApiKeys).set({ revokedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(staffApiKeys.id, id), sql`${staffApiKeys.revokedAt} is null`)).returning({ name: staffApiKeys.name })
  if (!row) throw appError(404, 'Kunci API tidak ditemukan atau sudah dicabut.', 'NOT_FOUND')
  await audit(ctx, 'api_key.revoke', id, { name: row.name })
}

/** Revoked keys can be removed from the list for good. */
export async function deleteApiKey(ctx: StaffContext, id: string) {
  assertPermission(ctx, 'api-keys.write')
  assertBrowserSession(ctx)
  const [row] = await ctx.db.delete(staffApiKeys).where(and(eq(staffApiKeys.id, id), sql`${staffApiKeys.revokedAt} is not null`)).returning({ name: staffApiKeys.name })
  if (!row) throw appError(409, 'Cabut kunci ini dulu sebelum menghapusnya.', 'CONFLICT')
  await audit(ctx, 'api_key.delete', id, { name: row.name })
}

/**
 * Bearer key → a staff context whose permissions are exactly the key's scopes. Unknown, revoked and expired keys
 * fail the same way; so does a key whose creator was deactivated. Each key has its own rate limit.
 */
export async function authenticateApiKey(base: CoreContext, key: string | null): Promise<StaffContext> {
  const unauthorized = () => appError(401, 'Kunci API tidak valid, sudah dicabut atau kedaluwarsa.', 'UNAUTHENTICATED')
  if (!key || !key.startsWith(API_KEY_PREFIX) || key.length > 200) throw unauthorized()
  const [row] = await base.db.select({ key: staffApiKeys, creatorActive: staffUsers.isActive }).from(staffApiKeys)
    .leftJoin(staffUsers, eq(staffUsers.id, staffApiKeys.createdByStaffId))
    .where(eq(staffApiKeys.keyHash, hashApiKey(key))).limit(1)
  const now = new Date()
  if (!row || row.key.revokedAt || (row.key.expiresAt && row.key.expiresAt <= now) || row.creatorActive === false) throw unauthorized()
  const apiKey = row.key
  const bucket = await consumeRateLimit(`api-key:${apiKey.id}`, API_KEY_RATE_LIMIT_PER_MINUTE, 60_000, base.db, now)
  if (!bucket.allowed) throw appError(429, 'Terlalu banyak permintaan dengan kunci ini. Coba lagi sebentar lagi.', 'RATE_LIMITED', { retryAfterSeconds: bucket.retryAfterSeconds })
  // "Terakhir dipakai" needs minute precision at most: one write a minute per key.
  if (!apiKey.lastUsedAt || now.getTime() - apiKey.lastUsedAt.getTime() > 60_000) {
    base.defer(base.db.update(staffApiKeys).set({ lastUsedAt: now, lastUsedIp: base.ip ?? null }).where(eq(staffApiKeys.id, apiKey.id)))
  }
  const scopes = apiKey.scopes.filter(scope => (API_KEY_SCOPES as readonly string[]).includes(scope))
  return {
    ...base,
    log: base.log.child({ apiKeyId: apiKey.id }),
    staffUserId: `api-key:${apiKey.id}`,
    staffName: `Kunci API: ${apiKey.name}`,
    permissions: new Set(scopes),
    isSuperAdmin: false,
    impersonatorId: null,
    apiKeyId: apiKey.id
  }
}
