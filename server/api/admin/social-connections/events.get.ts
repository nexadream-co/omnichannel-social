import { connectionEventsQuery, listConnectionEvents } from '../../../core/admin/connections'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'channels.read')
  return listConnectionEvents(ctx, validatedQuery(event, connectionEventsQuery))
})
