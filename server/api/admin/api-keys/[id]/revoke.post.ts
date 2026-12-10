import { revokeApiKey } from '../../../../core/api-keys'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'api-keys.write')
  await revokeApiKey(ctx, getRouterParam(event, 'id') ?? '')
  return { ok: true }
})
