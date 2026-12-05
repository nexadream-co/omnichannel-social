import { listNews, newsQuerySchema } from '../../core/news/service'

/** Beranda "Lagi rame". Same for every workspace, so a short private cache is enough. */
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspaceContext(event)
  const query = validatedQuery(event, newsQuerySchema)
  const result = await listNews(ctx, query)
  // An empty card is waiting for the read it just asked for: don't let the browser keep that answer.
  setResponseHeader(event, 'cache-control', result.items.length ? 'private, max-age=300' : 'no-store')
  return result
})
