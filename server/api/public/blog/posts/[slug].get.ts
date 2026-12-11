import { getPublishedPost } from '../../../../core/blog/public'

export default defineEventHandler(event => getPublishedPost(requestContext(event).db, getRouterParam(event, 'slug') ?? ''))
