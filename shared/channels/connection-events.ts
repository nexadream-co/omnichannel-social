/** What happened to a social account connection (`social_account_events.kind`), tracked for /admin/social-connections. */
export const CONNECTION_EVENT_KINDS = [
  'connected',
  'reconnected',
  'connect_failed',
  'disconnected',
  'needs_reauth',
  'revoked_by_platform',
  'disabled_by_plan',
  'reactivated',
  'workspace_deleted'
] as const
export type ConnectionEventKind = typeof CONNECTION_EVENT_KINDS[number]

/** Who caused it: the creator, a staff member, our own jobs, or the platform (deauthorize, data deletion). */
export const CONNECTION_EVENT_ACTORS = ['creator', 'staff', 'system', 'platform'] as const
export type ConnectionEventActor = typeof CONNECTION_EVENT_ACTORS[number]

/**
 * Machine reasons stored in `social_account_events.reason`. Connect failures reuse the `reason` the OAuth callback
 * already sends back to /app/accounts; the rest say why an account stopped working.
 */
export const CONNECTION_EVENT_REASONS = [
  // connect_failed
  'cancelled', 'state', 'exchange', 'personal_account', 'no_accounts', 'already_connected', 'plan_limit', 'error',
  // needs_reauth
  'publish', 'token_refresh', 'auto_reply', 'engagement', 'creator_info',
  // revoked_by_platform
  'deauthorize', 'data_deletion',
  // disabled_by_plan / reactivated
  'downgrade', 'owner_choice'
] as const
export type ConnectionEventReason = typeof CONNECTION_EVENT_REASONS[number]
