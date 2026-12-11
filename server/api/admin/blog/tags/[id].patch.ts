import { tagPatchSchema, updateTag } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.write')
  return updateTag(ctx, getRouterParam(event, 'id') ?? '', await readValidatedJson(event, tagPatchSchema))
})
