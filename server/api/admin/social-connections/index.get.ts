import { connectionsOverview, connectionsOverviewQuery } from '../../../core/admin/connections'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'channels.read')
  return connectionsOverview(ctx, validatedQuery(event, connectionsOverviewQuery))
})
