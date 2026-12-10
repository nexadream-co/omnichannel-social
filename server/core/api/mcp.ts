import { z } from 'zod'
import type { WorkspaceContext } from '../context'
import { API_OPERATIONS, findOperation } from './operations'

/**
 * A stateless MCP server (Streamable HTTP, JSON responses only): every POST to /api/mcp carries one JSON-RPC message
 * or a batch, authenticated by the same API key as /api/v1. No sessions and no server-sent events, so it runs on any
 * serverless host (docs/blueprint/19 §2). Tools are API_OPERATIONS.
 */
export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const
const SERVER_INFO = { name: 'socialz', title: 'Socialz.id', version: '1.0.0' }
const INSTRUCTIONS = 'Socialz.id schedules social media posts for Indonesian affiliate creators. Typical flow: list_accounts → (optional) list_product_links or create_product_link for a tracked short link → (optional) create_media_upload, PUT the file, complete_media_upload, poll get_media until ready → create_post with mode "schedule" and scheduledAt in the creator\'s timezone. Write captions in Bahasa Indonesia unless asked otherwise.'

export interface JsonRpcRequest { jsonrpc: '2.0', id?: string | number | null, method: string, params?: Record<string, unknown> }
type JsonRpcResponse = { jsonrpc: '2.0', id: string | number | null } & ({ result: unknown } | { error: { code: number, message: string, data?: unknown } })

const rpcError = (id: JsonRpcRequest['id'], code: number, message: string, data?: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } })

function toolList() {
  return API_OPERATIONS.map((op) => {
    const { $schema: _, ...inputSchema } = z.toJSONSchema(op.input, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>
    return {
      name: op.name,
      title: op.title,
      description: op.description,
      inputSchema,
      annotations: { title: op.title, readOnlyHint: op.readOnly, destructiveHint: op.name.startsWith('delete_'), openWorldHint: !op.readOnly }
    }
  })
}

/** An application error becomes a tool result with isError, so the model can read the Bahasa message and fix its call. */
function toolError(message: string, data?: unknown) {
  return { content: [{ type: 'text', text: data ? `${message}\n${JSON.stringify(data)}` : message }], isError: true }
}

async function callTool(ctx: WorkspaceContext, id: JsonRpcRequest['id'], params: Record<string, unknown> | undefined): Promise<JsonRpcResponse> {
  const op = findOperation(String(params?.name ?? ''))
  if (!op) return rpcError(id, -32602, `Unknown tool: ${String(params?.name)}`)
  const parsed = op.input.safeParse(params?.arguments ?? {})
  if (!parsed.success) return { jsonrpc: '2.0', id: id ?? null, result: toolError('Isian tidak valid.', z.flattenError(parsed.error)) }
  try {
    const value = await op.run(ctx, parsed.data)
    const structured = value && typeof value === 'object' && !Array.isArray(value) ? value : { value }
    return { jsonrpc: '2.0', id: id ?? null, result: { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: structured } }
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode
    if (statusCode && statusCode < 500) {
      const err = error as { statusMessage?: string, data?: Record<string, unknown> }
      return { jsonrpc: '2.0', id: id ?? null, result: toolError(err.statusMessage ?? 'Permintaan ditolak.', err.data) }
    }
    ctx.log.error('mcp.tool_failed', { tool: op.name, error })
    return { jsonrpc: '2.0', id: id ?? null, result: toolError('Terjadi kesalahan di server. Coba lagi sebentar lagi.') }
  }
}

/** One message in, one response out (null for a notification). */
export async function handleMcpMessage(ctx: WorkspaceContext, message: unknown): Promise<JsonRpcResponse | null> {
  if (!message || typeof message !== 'object' || (message as JsonRpcRequest).jsonrpc !== '2.0' || typeof (message as JsonRpcRequest).method !== 'string') {
    return rpcError(null, -32600, 'Invalid Request')
  }
  const { id, method, params } = message as JsonRpcRequest
  const isNotification = id === undefined
  if (isNotification) return null
  switch (method) {
    case 'initialize': {
      const asked = String(params?.protocolVersion ?? '')
      const protocolVersion = (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0]
      return { jsonrpc: '2.0', id, result: { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS } }
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} }
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: toolList() } }
    case 'tools/call':
      return callTool(ctx, id, params)
    case 'resources/list':
      return { jsonrpc: '2.0', id, result: { resources: [] } }
    case 'prompts/list':
      return { jsonrpc: '2.0', id, result: { prompts: [] } }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`)
  }
}

/** A single message or a batch; null when nothing needs an answer (notifications only → HTTP 202). */
export async function handleMcpBody(ctx: WorkspaceContext, body: unknown): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(body)) {
    if (!body.length) return rpcError(null, -32600, 'Invalid Request')
    const out = (await Promise.all(body.slice(0, 20).map(message => handleMcpMessage(ctx, message)))).filter((r): r is JsonRpcResponse => r !== null)
    return out.length ? out : null
  }
  return handleMcpMessage(ctx, body)
}
