import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { cronJobRuns, listCronJobs, updateCronJob } from '../../server/core/admin/cron'
import type { StaffContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { auditLogs, jobs, jobSchedules } from '../../server/core/db/schema'
import { fireDueSchedules } from '../../server/core/jobs/schedules'
import { describeCron } from '../../shared/utils/cron-jobs'
import { PERMISSION_KEYS } from '../../shared/utils/permissions'
import { testContext, truncate } from './helpers'

function staffCtx(permissions: string[] = [...PERMISSION_KEYS]): StaffContext {
  return { ...testContext(), staffUserId: 'staff-admin', staffName: 'Admin', permissions: new Set(permissions), isSuperAdmin: false, impersonatorId: null }
}

beforeEach(async () => {
  await truncate('jobs', 'job_schedules', 'audit_logs')
  await getDb().insert(jobSchedules).values([
    { name: 'billing.daily', cron: '5 0 * * *', tz: 'Asia/Jakarta', enabled: true },
    { name: 'links.health', cron: '41 * * * *', tz: 'Asia/Jakarta', enabled: false }
  ])
})
afterAll(closeDb)

describe('admin cron page', () => {
  it('lists next runs and the outcome of the last run', async () => {
    const now = new Date('2026-12-10T10:00:00Z')
    await fireDueSchedules(getDb(), now)
    const { items } = await listCronJobs(staffCtx(), now)
    const daily = items.find(i => i.name === 'billing.daily')!
    expect(daily.label).toBe('Penagihan harian')
    expect(daily.cronText).toBe('Setiap hari 00.05')
    expect(daily.nextRunAt).toBe('2026-12-10T17:05:00.000Z')
    expect(daily.lastRun?.status).toBe('queued')
    expect(items.find(i => i.name === 'links.health')!.nextRunAt).toBeNull()
  })

  it('changes the time and on/off, audited, and refuses a bad expression', async () => {
    await updateCronJob(staffCtx(), 'billing.daily', { cron: '30 1 * * *' })
    await updateCronJob(staffCtx(), 'links.health', { enabled: true })
    const rows = await getDb().select().from(jobSchedules)
    expect(rows.find(r => r.name === 'billing.daily')!.cron).toBe('30 1 * * *')
    expect(rows.find(r => r.name === 'links.health')!.enabled).toBe(true)
    expect(await getDb().select().from(auditLogs).where(eq(auditLogs.action, 'system.cron_update'))).toHaveLength(2)
    await expect(updateCronJob(staffCtx(), 'billing.daily', { cron: '99 * * * *' })).rejects.toMatchObject({ statusCode: 422 })
    await expect(updateCronJob(staffCtx(), 'billing.daily', { cron: '* * * *' })).rejects.toMatchObject({ statusCode: 422 })
    await expect(updateCronJob(staffCtx(), 'nope', { enabled: false })).rejects.toMatchObject({ statusCode: 404 })
  })

  it('needs settings.write to change and settings.read to look', async () => {
    await expect(updateCronJob(staffCtx(['settings.read']), 'billing.daily', { enabled: false })).rejects.toMatchObject({ statusCode: 403 })
    await expect(listCronJobs(staffCtx([]))).rejects.toMatchObject({ statusCode: 403 })
  })

  it('shows the run history of one schedule', async () => {
    await getDb().insert(jobs).values({ queue: 'billing.daily', payload: { manual: true }, status: 'dead', lastError: 'boom' })
    const { items } = await cronJobRuns(staffCtx(), 'billing.daily')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ manual: true, status: 'dead', error: 'boom' })
  })

  it('describes common expressions in Bahasa', () => {
    expect(describeCron('0 * * * *')).toBe('Setiap jam')
    expect(describeCron('17 * * * *')).toBe('Setiap jam, menit ke-17')
    expect(describeCron('0 19 * * 0')).toBe('Setiap Minggu 19.00')
    expect(describeCron('*/5 * * * *')).toBe('Setiap 5 menit')
    expect(describeCron('0 0 1 * *')).toBe('0 0 1 * *')
  })
})
