export default defineEventHandler(event => runApiOperation(event, 'complete_media_upload', { mediaId: getRouterParam(event, 'id') }))
