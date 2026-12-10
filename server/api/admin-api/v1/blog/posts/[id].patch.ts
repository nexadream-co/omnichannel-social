import { postPatchSchema, updatePost } from '../../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requireApiKey(event, 'blog.write')
  return updatePost(ctx, getRouterParam(event, 'id') ?? '', await readValidatedJson(event, postPatchSchema))
})
