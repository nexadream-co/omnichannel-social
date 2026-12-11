import { getPost } from '../../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requireApiKey(event, 'blog.read')
  return getPost(ctx, getRouterParam(event, 'id') ?? '')
})
