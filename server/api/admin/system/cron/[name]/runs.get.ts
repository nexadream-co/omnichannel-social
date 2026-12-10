import { cronJobRuns } from '../../../../../core/admin/cron'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'settings.read')
  return cronJobRuns(ctx, getRouterParam(event, 'name') ?? '')
})
