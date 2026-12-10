import { cronUpdateSchema, updateCronJob } from '../../../../../core/admin/cron'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'settings.write')
  return updateCronJob(ctx, getRouterParam(event, 'name') ?? '', await readValidatedJson(event, cronUpdateSchema))
})
