import { deletePost } from '../../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requireApiKey(event, 'blog.write')
  await deletePost(ctx, getRouterParam(event, 'id') ?? '')
  return { ok: true }
})
