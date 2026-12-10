import { CronExpressionParser } from 'cron-parser'
import { desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { describeCron, SCHEDULE_META } from '../../../shared/utils/cron-jobs'
import { recordAudit } from '../audit'
import { assertPermission, type StaffContext } from '../context'
import type { Database } from '../db/client'
import { jobs, jobSchedules, systemHeartbeat } from '../db/schema'
import { env } from '../env'
import { appError } from '../errors'

/** The tick is healthy when it beat within this window (a per-minute cron, with slack for one missed call). */
const TICK_STALE_SECONDS = 180

function nextRun(cron: string, tz: string, now: Date): string | null {
  try {
    return CronExpressionParser.parse(cron, { currentDate: now, tz }).next().toDate().toISOString()
  } catch {
    return null
  }
}

/** GET /api/admin/system/cron: every schedule with its next run and the outcome of its last run, plus tick health. */
export async function listCronJobs(ctx: StaffContext, now: Date = new Date()) {
  assertPermission(ctx, 'settings.read')
  const db = ctx.db as Database
  const [schedules, [tick]] = await Promise.all([
    db.select().from(jobSchedules).orderBy(jobSchedules.name),
    db.select().from(systemHeartbeat).where(eq(systemHeartbeat.name, 'tick'))
  ])
  const lastIds = schedules.map(s => s.lastJobId).filter((id): id is string => Boolean(id))
  const lastJobs = lastIds.length
    ? await db.select({ id: jobs.id, status: jobs.status, attempts: jobs.attempts, lastError: jobs.lastError, startedAt: jobs.startedAt, finishedAt: jobs.finishedAt }).from(jobs).where(inArray(jobs.id, lastIds))
    : []
  const byId = new Map(lastJobs.map(job => [job.id, job]))
  const tickAge = tick ? Math.round((now.getTime() - tick.beatAt.getTime()) / 1000) : null
  return {
    tick: {
      url: `${env().siteUrl}/api/internal/tick`,
      secretSet: Boolean(env().CRON_SECRET),
      lastBeatAt: tick?.beatAt.toISOString() ?? null,
      healthy: tickAge !== null && tickAge <= TICK_STALE_SECONDS
    },
    items: schedules.map((s) => {
      const last = s.lastJobId ? byId.get(s.lastJobId) : undefined
      return {
        name: s.name,
        label: SCHEDULE_META[s.name]?.label ?? s.name,
        description: SCHEDULE_META[s.name]?.description ?? null,
        cron: s.cron,
        cronText: describeCron(s.cron),
        tz: s.tz,
        enabled: s.enabled,
        lastSlot: s.lastSlot?.toISOString() ?? null,
        nextRunAt: s.enabled ? nextRun(s.cron, s.tz, now) : null,
        lastRun: last
          ? { id: last.id, status: last.status, attempts: last.attempts, error: last.lastError, startedAt: last.startedAt?.toISOString() ?? null, finishedAt: last.finishedAt?.toISOString() ?? null }
          : null
      }
    })
  }
}

export const cronUpdateSchema = z.object({
  cron: z.string().trim().min(9).max(100).optional(),
  enabled: z.boolean().optional()
}).refine(v => v.cron !== undefined || v.enabled !== undefined, { message: 'Tidak ada yang diubah.' })

/**
 * PATCH /api/admin/system/cron/:name: turn a schedule on or off, or change its time. A new expression must parse and
 * fire at most once a minute (the tick's resolution). lastSlot is kept, so a change never fires a past slot twice.
 */
export async function updateCronJob(ctx: StaffContext, name: string, input: z.infer<typeof cronUpdateSchema>) {
  assertPermission(ctx, 'settings.write')
  const db = ctx.db as Database
  const [row] = await db.select().from(jobSchedules).where(eq(jobSchedules.name, name))
  if (!row) throw appError(404, 'Jadwal tidak ditemukan.', 'NOT_FOUND')
  if (input.cron !== undefined) {
    if (input.cron.split(/\s+/).length !== 5) throw appError(422, 'Pakai 5 bagian: menit jam tanggal bulan hari, misalnya "0 7 * * *".', 'VALIDATION_FAILED', { field: 'cron' })
    try {
      CronExpressionParser.parse(input.cron, { tz: row.tz })
    } catch {
      throw appError(422, 'Format jadwal tidak dikenali. Contoh: "0 7 * * *" untuk setiap hari jam 07.00.', 'VALIDATION_FAILED', { field: 'cron' })
    }
  }
  const patch = { ...(input.cron !== undefined ? { cron: input.cron } : {}), ...(input.enabled !== undefined ? { enabled: input.enabled } : {}) }
  await db.update(jobSchedules).set(patch).where(eq(jobSchedules.name, name))
  await recordAudit(ctx, {
    audience: 'staff', action: 'system.cron_update', actorId: ctx.staffUserId, actorName: ctx.staffName,
    targetType: 'job_schedule', targetId: name, metadata: { before: { cron: row.cron, enabled: row.enabled }, after: patch }
  })
  return { name, ...patch }
}

/** GET /api/admin/system/cron/:name/runs: the last 20 runs of one schedule (manual runs included). */
export async function cronJobRuns(ctx: StaffContext, name: string) {
  assertPermission(ctx, 'settings.read')
  const db = ctx.db as Database
  const [row] = await db.select({ name: jobSchedules.name }).from(jobSchedules).where(eq(jobSchedules.name, name))
  if (!row) throw appError(404, 'Jadwal tidak ditemukan.', 'NOT_FOUND')
  const rows = await db.select({ id: jobs.id, status: jobs.status, attempts: jobs.attempts, lastError: jobs.lastError, payload: jobs.payload, createdAt: jobs.createdAt, startedAt: jobs.startedAt, finishedAt: jobs.finishedAt })
    .from(jobs).where(eq(jobs.queue, name)).orderBy(desc(jobs.createdAt)).limit(20)
  return {
    items: rows.map(r => ({
      id: r.id, status: r.status, attempts: r.attempts, error: r.lastError,
      manual: Boolean((r.payload as { manual?: boolean } | null)?.manual),
      createdAt: r.createdAt.toISOString(), startedAt: r.startedAt?.toISOString() ?? null, finishedAt: r.finishedAt?.toISOString() ?? null,
      durationMs: r.startedAt && r.finishedAt ? r.finishedAt.getTime() - r.startedAt.getTime() : null
    }))
  }
}
