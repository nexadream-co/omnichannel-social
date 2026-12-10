import { listWorkspaceActivity, workspaceActivityQuerySchema } from '../../../core/workspace-activity'

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  return listWorkspaceActivity(ctx, validatedQuery(event, workspaceActivityQuerySchema))
})
