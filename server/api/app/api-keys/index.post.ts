import { apiKeyCreateSchema, createApiKey } from '../../../core/api-keys'

/** The answer carries the key once; it is never shown again. */
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  return createApiKey(ctx, await readValidatedJson(event, apiKeyCreateSchema))
})
