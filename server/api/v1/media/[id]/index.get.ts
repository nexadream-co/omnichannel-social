export default defineEventHandler(event => runApiOperation(event, 'get_media', { mediaId: getRouterParam(event, 'id') }))
