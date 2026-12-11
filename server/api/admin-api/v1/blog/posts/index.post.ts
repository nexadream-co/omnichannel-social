import { createPost, postCreateSchema } from '../../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requireApiKey(event, 'blog.write')
  setResponseStatus(event, 201)
  return createPost(ctx, await readValidatedJson(event, postCreateSchema))
})
