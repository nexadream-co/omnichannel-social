import { and, count, desc, eq, gte } from 'drizzle-orm'
import { z } from 'zod'
import { AUDIT_ACTION_LABELS } from '../../shared/utils/audit'
import { assertAbility, type WorkspaceContext } from './context'
import { auditLogs } from './db/schema'
import { limit, requireEntitlement } from './entitlements'

export const workspaceActivityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
})

/**
 * GET /api/app/activity: who did what in this workspace (plan feature activityLog), newest first, only as far back
 * as the plan's activityLogRetentionDays. Staff actions taken while impersonating are marked, never hidden.
 */
export async function listWorkspaceActivity(ctx: WorkspaceContext, query: z.infer<typeof workspaceActivityQuerySchema>) {
  assertAbility(ctx, 'activity.read')
  await requireEntitlement(ctx, 'activityLog')
  const days = await limit(ctx.workspaceId, 'activityLogRetentionDays', ctx.db)
  const where = and(
    eq(auditLogs.workspaceId, ctx.workspaceId),
    eq(auditLogs.audience, 'creator'),
    days > 0 ? gte(auditLogs.createdAt, new Date(Date.now() - days * 86_400_000)) : undefined
  )
  const [rows, [total]] = await Promise.all([
    ctx.db.select({ id: auditLogs.id, action: auditLogs.action, actorName: auditLogs.actorName, impersonatorId: auditLogs.impersonatorId, targetType: auditLogs.targetType, createdAt: auditLogs.createdAt })
      .from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit),
    ctx.db.select({ n: count() }).from(auditLogs).where(where)
  ])
  const n = total?.n ?? 0
  return {
    items: rows.map(row => ({ ...row, label: AUDIT_ACTION_LABELS[row.action] ?? row.action, byStaff: Boolean(row.impersonatorId), impersonatorId: undefined })),
    meta: { page: query.page, limit: query.limit, total: n, pageCount: Math.max(1, Math.ceil(n / query.limit)), retentionDays: days }
  }
}
