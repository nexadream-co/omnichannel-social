import { handleMcpBody } from '../core/api/mcp'

/**
 * MCP over Streamable HTTP, stateless and JSON-only (server/core/api/mcp.ts). Clients connect with the URL
 * https://<site>/api/mcp and the header `Authorization: Bearer sz_…`. There is no event stream, so GET is 405.
 */
export default defineEventHandler(async (event) => {
  if (event.method !== 'POST') {
    setResponseHeader(event, 'allow', 'POST')
    throw createError({ statusCode: 405, statusMessage: 'Method Not Allowed' })
  }
  const ctx = await requireApiContext(event)
  const body = await readBody(event).catch(() => undefined)
  if (body === undefined) return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
  const response = await handleMcpBody(ctx, body)
  if (response === null) {
    setResponseStatus(event, 202)
    return ''
  }
  return response
})
