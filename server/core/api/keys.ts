import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { WorkspaceRoleSlug } from '../../../shared/utils/workspace-abilities'
import { recordAudit } from '../audit'
import { assertAbility, type CoreContext, type WorkspaceContext } from '../context'
import { randomToken, sha256 } from '../crypto'
import { workspaceApiKeys, users, workspaceMembers, workspaces } from '../db/schema'
import { requireEntitlement } from '../entitlements'
import { appError } from '../errors'
import { assertRateLimit } from '../rate-limit'

/** Every key starts with this, so leaked keys are easy to spot in code and logs. */
export const API_KEY_PREFIX = 'sz_'
export const MAX_ACTIVE_KEYS = 10
/** Requests per key per minute, shared by /api/v1 and /api/mcp. */
export const API_RATE_LIMIT = { limit: 120, windowMs: 60_000 }

export const apiKeyCreateSchema = z.object({ name: z.string().trim().min(1).max(60) })

function toView(row: typeof workspaceApiKeys.$inferSelect & { createdByName?: string | null }) {
  return {
    id: row.id,
    name: row.name,
    hint: `${API_KEY_PREFIX}…${row.keyHint}`,
    createdByName: row.createdByName ?? null,
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt
  }
}

/** GET /api/app/api-keys: the workspace's active keys (never the key itself). Owner only, plan feature apiAccess. */
export async function listApiKeys(ctx: WorkspaceContext) {
  assertAbility(ctx, 'api.manage')
  await requireEntitlement(ctx, 'apiAccess')
  const rows = await ctx.db.select({ key: workspaceApiKeys, createdByName: users.name }).from(workspaceApiKeys)
    .leftJoin(users, eq(users.id, workspaceApiKeys.userId))
    .where(and(eq(workspaceApiKeys.workspaceId, ctx.workspaceId), isNull(workspaceApiKeys.revokedAt)))
    .orderBy(desc(workspaceApiKeys.createdAt))
  return { items: rows.map(row => toView({ ...row.key, createdByName: row.createdByName })) }
}

/** POST /api/app/api-keys: the only response that ever carries the key. */
export async function createApiKey(ctx: WorkspaceContext, input: z.infer<typeof apiKeyCreateSchema>) {
  assertAbility(ctx, 'api.manage')
  await requireEntitlement(ctx, 'apiAccess')
  if (!ctx.userId) throw appError(403, 'Kunci hanya bisa dibuat oleh anggota.', 'FORBIDDEN')
  if (ctx.impersonatorId) throw appError(403, 'Kunci tidak bisa dibuat saat menyamar.', 'FORBIDDEN')
  const [active] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(workspaceApiKeys)
    .where(and(eq(workspaceApiKeys.workspaceId, ctx.workspaceId), isNull(workspaceApiKeys.revokedAt)))
  if ((active?.n ?? 0) >= MAX_ACTIVE_KEYS) {
    throw appError(422, `Maksimal ${MAX_ACTIVE_KEYS} kunci aktif. Cabut kunci yang tidak dipakai dulu.`, 'API_KEY_LIMIT')
  }
  const key = `${API_KEY_PREFIX}${randomToken(24)}`
  const [row] = await ctx.db.insert(workspaceApiKeys).values({
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    name: input.name,
    keyHash: sha256(key),
    keyHint: key.slice(-4)
  }).returning()
  await recordAudit(ctx, { audience: 'creator', action: 'workspace_api_key.create', actorId: ctx.userId, workspaceId: ctx.workspaceId, targetType: 'workspace_api_key', targetId: row!.id, metadata: { name: input.name } })
  return { key, item: toView(row!) }
}

/** DELETE /api/app/api-keys/:id: stops working on the next request. */
export async function revokeApiKey(ctx: WorkspaceContext, id: string) {
  assertAbility(ctx, 'api.manage')
  const [row] = await ctx.db.update(workspaceApiKeys).set({ revokedAt: new Date() })
    .where(and(eq(workspaceApiKeys.id, id), eq(workspaceApiKeys.workspaceId, ctx.workspaceId), isNull(workspaceApiKeys.revokedAt)))
    .returning({ id: workspaceApiKeys.id, name: workspaceApiKeys.name })
  if (!row) throw appError(404, 'Kunci tidak ditemukan.', 'NOT_FOUND')
  await recordAudit(ctx, { audience: 'creator', action: 'workspace_api_key.revoke', actorId: ctx.userId, impersonatorId: ctx.impersonatorId, workspaceId: ctx.workspaceId, targetType: 'workspace_api_key', targetId: row.id, metadata: { name: row.name } })
  return { ok: true }
}

const invalidKey = () => appError(401, 'Kunci API tidak dikenal atau sudah dicabut.', 'INVALID_API_KEY')

/**
 * Turns `Authorization: Bearer sz_…` into a WorkspaceContext: the key is live, its member is still active in the
 * workspace (their role today is the key's role), the workspace is usable and its plan still has apiAccess (402).
 */
export async function authenticateApiKey(base: CoreContext, authorization: string | null | undefined): Promise<WorkspaceContext & { apiKeyId: string }> {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? '')
  const key = match?.[1]
  if (!key?.startsWith(API_KEY_PREFIX)) throw invalidKey()
  const [row] = await base.db.select({ key: workspaceApiKeys, role: workspaceMembers.role, memberActive: workspaceMembers.isActive, userActive: users.isActive, workspace: workspaces })
    .from(workspaceApiKeys)
    .innerJoin(workspaces, eq(workspaces.id, workspaceApiKeys.workspaceId))
    .innerJoin(users, eq(users.id, workspaceApiKeys.userId))
    .leftJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, workspaceApiKeys.workspaceId), eq(workspaceMembers.userId, workspaceApiKeys.userId)))
    .where(eq(workspaceApiKeys.keyHash, sha256(key))).limit(1)
  if (!row || row.key.revokedAt || !row.role || !row.memberActive || !row.userActive) throw invalidKey()
  if (row.workspace.deletedAt) throw appError(403, 'Akun ini sudah dihapus.', 'WORKSPACE_DELETED')
  if (row.workspace.status === 'suspended') throw appError(403, 'Akun kamu sedang ditangguhkan.', 'WORKSPACE_SUSPENDED')
  await assertRateLimit('api', row.key.id, API_RATE_LIMIT.limit, API_RATE_LIMIT.windowMs, base.db)
  const ctx = {
    ...base,
    log: base.log.child({ workspaceId: row.key.workspaceId, userId: row.key.userId, apiKeyId: row.key.id }),
    workspaceId: row.key.workspaceId,
    userId: row.key.userId,
    role: row.role as WorkspaceRoleSlug,
    impersonatorId: null,
    apiKeyId: row.key.id
  }
  await requireEntitlement(ctx, 'apiAccess')
  // At most one write per key per minute.
  if (!row.key.lastUsedAt || Date.now() - row.key.lastUsedAt.getTime() > 60_000) {
    base.defer(base.db.update(workspaceApiKeys).set({ lastUsedAt: new Date() }).where(eq(workspaceApiKeys.id, row.key.id)))
  }
  return ctx
}
