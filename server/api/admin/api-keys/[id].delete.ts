import { deleteApiKey } from '../../../core/api-keys'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'api-keys.write')
  await deleteApiKey(ctx, getRouterParam(event, 'id') ?? '')
  return { ok: true }
})
