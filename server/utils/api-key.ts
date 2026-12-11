import type { H3Event } from 'h3'
import type { ApiKeyScope } from '../../shared/utils/api-keys'
import { authenticateApiKey } from '../core/api-keys'
import type { StaffContext } from '../core/context'
import { appError } from '../core/errors'
import { requestContext } from './context'

/** `Authorization: Bearer sza_…` (or `X-Api-Key: sza_…`) → staff context limited to the key's scopes. 403 without the scope. */
export async function requireApiKey(event: H3Event, scope?: ApiKeyScope): Promise<StaffContext> {
  const ctx = (event.context.apiKeyContext as StaffContext | undefined) ?? await authenticateApiKey(requestContext(event), readApiKey(event))
  event.context.apiKeyContext = ctx
  if (scope && !ctx.permissions.has(scope)) throw appError(403, `Kunci API ini tidak punya akses "${scope}".`, 'FORBIDDEN', { permission: scope })
  return ctx
}

function readApiKey(event: H3Event): string | null {
  const header = getRequestHeader(event, 'authorization')
  const bearer = header && /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1]
  return bearer || getRequestHeader(event, 'x-api-key')?.trim() || null
}
