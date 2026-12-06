import { captionIdeas, captionIdeasSchema } from '../../../core/captions'

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  return captionIdeas(ctx, await readValidatedJson(event, captionIdeasSchema))
})
