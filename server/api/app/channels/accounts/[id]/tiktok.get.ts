import { tiktokCreatorInfo } from '../../../../../core/social-accounts'

/** TikTok's creator_info for the composer's TikTok card (who can see the post, comments / Duet / Stitch). */
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  return tiktokCreatorInfo(ctx, getRouterParam(event, 'id') ?? '')
})
