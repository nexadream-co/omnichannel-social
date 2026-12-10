import { listPosts, postListQuery } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.read')
  return listPosts(ctx, validatedQuery(event, postListQuery))
})
