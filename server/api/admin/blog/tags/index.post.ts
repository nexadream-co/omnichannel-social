import { createTag, tagSchema } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.write')
  return createTag(ctx, await readValidatedJson(event, tagSchema))
})
