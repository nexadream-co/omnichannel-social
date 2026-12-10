import { listApiKeys } from '../../../core/api-keys'

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  return listApiKeys(ctx)
})
