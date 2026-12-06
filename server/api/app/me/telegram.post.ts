import { createTelegramLink } from '../../../core/telegram'

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  requireNotImpersonating(ctx)
  return createTelegramLink(ctx)
})
