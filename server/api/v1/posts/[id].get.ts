export default defineEventHandler(event => runApiOperation(event, 'get_post', { postId: getRouterParam(event, 'id') }))
