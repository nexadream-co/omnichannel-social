import { apiKeyCreateSchema, createApiKey } from '../../../core/api-keys'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'api-keys.write')
  return createApiKey(ctx, await readValidatedJson(event, apiKeyCreateSchema))
})
