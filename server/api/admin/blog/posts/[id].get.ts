import { getPost } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.read')
  return getPost(ctx, getRouterParam(event, 'id') ?? '')
})
