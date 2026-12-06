import type { Platform } from '../../shared/channels/types'
import type { ConnectionEventActor, ConnectionEventKind, ConnectionEventReason } from '../../shared/channels/connection-events'
import type { Executor } from './db/client'
import { socialAccountEvents } from './db/schema'

export interface AccountEventInput {
  workspaceId: string
  socialAccountId?: string | null
  platform: Platform
  kind: ConnectionEventKind
  actor: ConnectionEventActor
  reason?: ConnectionEventReason | null
  username?: string | null
}

/** Appends connection history rows. Pass the transaction that changes the account, so the two land together. */
export async function recordAccountEvents(db: Executor, events: AccountEventInput[]) {
  if (!events.length) return
  await db.insert(socialAccountEvents).values(events.map(e => ({
    workspaceId: e.workspaceId,
    socialAccountId: e.socialAccountId ?? null,
    platform: e.platform,
    kind: e.kind,
    actor: e.actor,
    reason: e.reason ?? null,
    username: e.username ?? null
  })))
}

export const recordAccountEvent = (db: Executor, event: AccountEventInput) => recordAccountEvents(db, [event])

/** The connect-failure reason for an error thrown while connecting: the callback's own `reason`, else from the code. */
export function connectFailureReason(error: unknown): ConnectionEventReason {
  const data = (error as { data?: { reason?: string, code?: string } } | null)?.data
  const known = ['cancelled', 'state', 'exchange', 'personal_account', 'no_accounts'] as const
  const reason = known.find(r => r === data?.reason)
  if (reason) return reason
  if (data?.code === 'CONFLICT') return 'already_connected'
  if (data?.code === 'LIMIT_REACHED' || data?.code === 'PLAN_REQUIRED') return 'plan_limit'
  return 'error'
}
