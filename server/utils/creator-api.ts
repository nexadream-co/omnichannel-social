import type { H3Event } from 'h3'
import { authenticateApiKey } from '../core/api/keys'
import { findOperation } from '../core/api/operations'
import type { WorkspaceContext } from '../core/context'

/** Bearer-key auth for /api/v1 and /api/mcp. A 401 says how to authenticate (RFC 6750). */
export async function requireApiContext(event: H3Event): Promise<WorkspaceContext> {
  if (event.context.apiContext) return event.context.apiContext as WorkspaceContext
  try {
    const ctx = await authenticateApiKey(requestContext(event), getRequestHeader(event, 'authorization'))
    event.context.apiContext = ctx
    return ctx
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode === 401) setResponseHeader(event, 'www-authenticate', 'Bearer realm="socialz"')
    throw error
  }
}

/** Runs one API operation (server/core/api/operations.ts) from a REST route; input comes from the route, query or body. */
export async function runApiOperation(event: H3Event, name: string, input: Record<string, unknown>) {
  const op = findOperation(name)
  if (!op) throw createError({ statusCode: 500 })
  const ctx = await requireApiContext(event)
  return op.run(ctx, parseOrThrow(op.input, input))
}

export async function apiJsonBody(event: H3Event): Promise<Record<string, unknown>> {
  assertJsonRequest(event)
  const body = await readBody(event).catch(() => undefined)
  return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}
}
