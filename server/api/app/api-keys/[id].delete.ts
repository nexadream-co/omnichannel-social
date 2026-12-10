import { revokeApiKey } from '../../../core/api-keys'

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  return revokeApiKey(ctx, getRouterParam(event, 'id') ?? '')
})
