import { createPost, postCreateSchema } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.write')
  return createPost(ctx, await readValidatedJson(event, postCreateSchema))
})
