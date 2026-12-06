import { createHmac } from 'node:crypto'
import { and, count, eq, gt, inArray, lt, ne, notInArray, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { PLATFORM_META } from '../../shared/channels/registry'
import type { ConnectionEventReason } from '../../shared/channels/connection-events'
import type { Platform } from '../../shared/channels/types'
import { recordAudit } from './audit'
import type { ConnectedAccount, DecryptedSocialAccount, OAuthOptions } from './channels/adapter'
import { ChannelError } from './channels/adapter'
import { getAdapter } from './channels/registry'
import { assertAbility, type WorkspaceContext } from './context'
import { decrypt, encrypt, randomToken } from './crypto'
import type { Database, Executor } from './db/client'
import { channelConnectSessions, dmRules, jobs, postTargets, socialAccounts } from './db/schema'
import { assertWithinLimit, invalidateEntitlements } from './entitlements'
import { env } from './env'
import { appError } from './errors'
import { consumeRateLimit } from './rate-limit'
import { getSettingBool } from './settings'
import { enqueueAvatarMirror } from './social-account-avatar'
import { connectFailureReason, recordAccountEvent } from './social-account-events'

export const OAUTH_STATE_COOKIE = 'socialz_oauth'
const SESSION_TTL_MS = 15 * 60_000

const aad = (accountId: string, platform: Platform) => `${accountId}|${platform}`

export function redirectUri(platform: Platform): string {
  return `${env().siteUrl}/api/app/channels/${platform}/callback`
}

/**
 * PKCE verifier for an OAuth state (RFC 7636): derived, not stored, so the callback can rebuild it from the state the
 * platform sends back (which must also match our cookie). 43 base64url characters.
 */
export function pkceVerifier(state: string): string {
  const secret = env().SETTINGS_SECRET
  if (!secret) throw new Error('SETTINGS_SECRET is required to connect accounts')
  return createHmac('sha256', secret).update(`pkce|${state}`).digest('base64url')
}

/** Admin switches that add optional permissions to the consent screen, and the PKCE verifier (read at start and at callback). */
async function oauthOptions(db: Executor, state: string): Promise<OAuthOptions> {
  return { tagSearch: await getSettingBool('channels.hashtags.threadsSearchEnabled', db), pkceVerifier: pkceVerifier(state) }
}

function adapterFor(platform: Platform) {
  const adapter = getAdapter(platform)
  if (!adapter) throw appError(404, `${PLATFORM_META[platform].name} segera hadir.`, 'NOT_FOUND')
  if (!adapter.isConfigured()) throw appError(503, `Menghubungkan ${PLATFORM_META[platform].name} belum tersedia. Coba lagi nanti.`, 'SERVICE_UNAVAILABLE')
  return adapter
}

/** Connecting hands us a token for someone's Instagram: owner-only, verified email, rate-limited (docs/blueprint/03 §4, 04 §2.1). */
export async function startConnect(ctx: WorkspaceContext & { emailVerified: boolean }, platform: Platform) {
  assertAbility(ctx, 'accounts.manage')
  if (!ctx.emailVerified) throw appError(403, 'Verifikasi email kamu dulu untuk menghubungkan akun media sosial.', 'EMAIL_NOT_VERIFIED')
  const adapter = adapterFor(platform)
  const limited = await consumeRateLimit(`oauth:channel:${ctx.userId}`, 20, 15 * 60_000, ctx.db)
  if (!limited.allowed) throw appError(429, 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.', 'RATE_LIMITED', { retryAfterSeconds: limited.retryAfterSeconds })
  const state = randomToken(24)
  return { url: adapter.oauth.authorizeUrl(state, redirectUri(platform), await oauthOptions(ctx.db, state)), cookie: `${platform}.${state}` }
}

export function toView(row: typeof socialAccounts.$inferSelect) {
  return {
    id: row.id,
    platform: row.platform,
    username: row.username,
    avatarUrl: row.avatarUrl,
    status: row.status,
    tokenExpiresAt: row.tokenExpiresAt,
    createdAt: row.createdAt
  }
}

async function activeCount(db: Executor, workspaceId: string) {
  const [row] = await db.select({ n: count() }).from(socialAccounts).where(and(eq(socialAccounts.workspaceId, workspaceId), eq(socialAccounts.status, 'active')))
  return row?.n ?? 0
}

/**
 * Inserts new accounts (plan limit applies) and refreshes reconnected ones (no limit: same account).
 * An account already live in another workspace is refused, so webhooks route unambiguously.
 */
export async function connectAccounts(ctx: WorkspaceContext, platform: Platform, accounts: ConnectedAccount[]) {
  assertAbility(ctx, 'accounts.manage')
  const connected: string[] = []
  for (const account of accounts) {
    const [existing] = await ctx.db.select().from(socialAccounts)
      .where(and(eq(socialAccounts.platform, platform), eq(socialAccounts.externalId, account.externalId), ne(socialAccounts.status, 'revoked')))
      .limit(1)
    if (existing && existing.workspaceId !== ctx.workspaceId) {
      const name = [PLATFORM_META[platform].name, account.username].filter(Boolean).join(' ')
      throw appError(409, `${name} sudah terhubung ke akun Socialz.id lain.`, 'CONFLICT')
    }
    const id = existing?.id ?? uuidv7()
    const values = {
      username: account.username,
      avatarUrl: account.avatarUrl,
      accessTokenEnc: encrypt(account.accessToken, aad(id, platform)),
      refreshTokenEnc: account.refreshToken ? encrypt(account.refreshToken, aad(id, platform)) : null,
      tokenExpiresAt: account.tokenExpiresAt,
      scopes: account.scopes,
      meta: account.meta,
      status: 'active' as const,
      updatedAt: new Date()
    }
    if (existing) {
      // Reconnecting a disabled-by-plan account still counts against the limit.
      if (existing.status === 'disabled') await assertWithinLimit(ctx, 'socialAccounts', await activeCount(ctx.db, ctx.workspaceId))
      await ctx.db.update(socialAccounts).set(values).where(eq(socialAccounts.id, id))
      // Targets paused while the account needed reconnecting go back to scheduled (ARCHITECTURE §8.2).
      await ctx.db.update(postTargets).set({ status: 'scheduled', updatedAt: new Date() })
        .where(and(eq(postTargets.workspaceId, ctx.workspaceId), eq(postTargets.socialAccountId, id), eq(postTargets.status, 'needs_reauth')))
    } else {
      await assertWithinLimit(ctx, 'socialAccounts', await activeCount(ctx.db, ctx.workspaceId))
      await ctx.db.insert(socialAccounts).values({ id, workspaceId: ctx.workspaceId, platform, externalId: account.externalId, ...values })
    }
    connected.push(id)
    await recordAccountEvent(ctx.db, { workspaceId: ctx.workspaceId, socialAccountId: id, platform, kind: existing ? 'reconnected' : 'connected', actor: 'creator', username: account.username })
    await recordAudit(ctx, { audience: 'creator', action: 'social_account.connect', workspaceId: ctx.workspaceId, targetType: 'social_account', targetId: id, metadata: { userId: ctx.userId, platform, username: account.username, reconnect: Boolean(existing) } })
  }
  // Platform photo URLs expire: copy them into our storage so avatars never turn into broken images.
  await enqueueAvatarMirror(ctx.db, ctx.workspaceId, connected)
  await invalidateEntitlements(ctx.workspaceId, ctx.db)
  return { connected }
}

export type CallbackResult = { kind: 'connected', count: number } | { kind: 'pick', sessionId: string }

/** Logs a failed connect for /admin/social-connections, then lets the error continue to the creator. */
async function trackingConnectFailure<T>(ctx: WorkspaceContext, platform: Platform, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    await recordAccountEvent(ctx.db, { workspaceId: ctx.workspaceId, platform, kind: 'connect_failed', actor: 'creator', reason: connectFailureReason(error) })
      .catch(failure => ctx.log.error('channels.connect_failure_not_tracked', { error: failure }))
    throw error
  }
}

/** The OAuth callback: verify state, exchange the code, then connect directly or hand over to the picker. */
export async function handleConnectCallback(ctx: WorkspaceContext, platform: Platform, input: { code?: string, state?: string, error?: string }, cookie: string | undefined, fetchImpl: typeof fetch = fetch): Promise<CallbackResult> {
  assertAbility(ctx, 'accounts.manage')
  return trackingConnectFailure(ctx, platform, () => connectCallback(ctx, platform, input, cookie, fetchImpl))
}

async function connectCallback(ctx: WorkspaceContext, platform: Platform, input: { code?: string, state?: string, error?: string }, cookie: string | undefined, fetchImpl: typeof fetch): Promise<CallbackResult> {
  if (input.error) throw appError(400, 'Menghubungkan akun dibatalkan.', 'VALIDATION_FAILED', { reason: 'cancelled' })
  if (!input.code || !input.state || cookie !== `${platform}.${input.state}`) {
    throw appError(400, 'Sesi menghubungkan akun sudah berakhir. Coba lagi.', 'VALIDATION_FAILED', { reason: 'state' })
  }
  const adapter = adapterFor(platform)
  let accounts: ConnectedAccount[]
  try {
    accounts = await adapter.oauth.exchange(input.code, redirectUri(platform), fetchImpl, await oauthOptions(ctx.db, input.state))
  } catch (error) {
    const detail = adapter.normalizeError(error)
    ctx.log.warn('channels.exchange_failed', { platform, kind: detail.kind, code: detail.code, subcode: detail.subcode, message: detail.message, fbtraceId: detail.fbtraceId })
    if (detail.code === 'PERSONAL_ACCOUNT') {
      throw appError(400, 'Akun Instagram pribadi belum bisa dipakai. Ubah ke akun Kreator atau Bisnis (gratis, 1 menit), lalu hubungkan lagi.', 'VALIDATION_FAILED', { reason: 'personal_account' })
    }
    throw appError(502, `${PLATFORM_META[platform].name} sedang tidak bisa dihubungi. Coba lagi sebentar lagi.`, 'SERVER_ERROR', { reason: 'exchange' })
  }
  if (!accounts.length) {
    const copy = platform === 'facebook'
      ? 'Tidak ada Halaman Facebook yang bisa kamu kelola. Buat Halaman dulu, lalu hubungkan lagi.'
      : platform === 'youtube' ? 'Akun Google ini belum punya channel YouTube. Buat channel dulu di YouTube, lalu hubungkan lagi.' : 'Tidak ada akun yang bisa dihubungkan.'
    throw appError(400, copy, 'VALIDATION_FAILED', { reason: 'no_accounts' })
  }
  if (accounts.length === 1) {
    const result = await connectAccounts(ctx, platform, accounts)
    return { kind: 'connected', count: result.connected.length }
  }
  const [session] = await ctx.db.insert(channelConnectSessions).values({
    workspaceId: ctx.workspaceId, userId: ctx.userId!, platform,
    payloadEnc: encrypt(JSON.stringify(accounts), `connect|${ctx.workspaceId}`),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS)
  }).returning({ id: channelConnectSessions.id })
  return { kind: 'pick', sessionId: session!.id }
}

async function loadSession(ctx: WorkspaceContext, sessionId: string) {
  const [row] = await ctx.db.select().from(channelConnectSessions)
    .where(and(eq(channelConnectSessions.id, sessionId), eq(channelConnectSessions.workspaceId, ctx.workspaceId), eq(channelConnectSessions.userId, ctx.userId ?? '')))
    .limit(1)
  if (!row || row.expiresAt < new Date()) throw appError(404, 'Sesi pilih akun sudah berakhir. Hubungkan lagi.', 'NOT_FOUND')
  // JSON round trip turns Dates into strings; revive them before they reach a timestamp column.
  const parsed = JSON.parse(decrypt(row.payloadEnc, `connect|${ctx.workspaceId}`) || '[]') as (Omit<ConnectedAccount, 'tokenExpiresAt'> & { tokenExpiresAt: string | null })[]
  const accounts: ConnectedAccount[] = parsed.map(a => ({ ...a, tokenExpiresAt: a.tokenExpiresAt ? new Date(a.tokenExpiresAt) : null }))
  return { row, accounts }
}

/** The picker shows names and pictures only, never tokens. */
export async function getConnectSession(ctx: WorkspaceContext, sessionId: string) {
  assertAbility(ctx, 'accounts.manage')
  const { row, accounts } = await loadSession(ctx, sessionId)
  const existing = await ctx.db.select({ externalId: socialAccounts.externalId }).from(socialAccounts)
    .where(and(eq(socialAccounts.workspaceId, ctx.workspaceId), eq(socialAccounts.platform, row.platform), eq(socialAccounts.status, 'active')))
  const already = new Set(existing.map(e => e.externalId))
  return { platform: row.platform, accounts: accounts.map(a => ({ externalId: a.externalId, username: a.username, avatarUrl: a.avatarUrl, alreadyConnected: already.has(a.externalId) })) }
}

export async function completeConnectSession(ctx: WorkspaceContext, sessionId: string, externalIds: string[]) {
  assertAbility(ctx, 'accounts.manage')
  const { row, accounts } = await loadSession(ctx, sessionId)
  const chosen = accounts.filter(a => externalIds.includes(a.externalId))
  if (!chosen.length) throw appError(400, 'Pilih minimal satu akun.', 'VALIDATION_FAILED', { field: 'externalIds' })
  const result = await trackingConnectFailure(ctx, row.platform, () => connectAccounts(ctx, row.platform, chosen))
  await ctx.db.delete(channelConnectSessions).where(eq(channelConnectSessions.id, sessionId))
  return { connected: result.connected.length }
}

export async function listSocialAccounts(ctx: WorkspaceContext, opts: { withUsage?: boolean } = {}) {
  assertAbility(ctx, 'posts.read')
  const rows = await ctx.db.select().from(socialAccounts)
    .where(and(eq(socialAccounts.workspaceId, ctx.workspaceId), ne(socialAccounts.status, 'revoked')))
    .orderBy(socialAccounts.createdAt)
  if (!opts.withUsage) return { items: rows.map(toView) }
  // What a downgrade would pause per account: upcoming targets (drafted ones count) and live Balas Otomatis rules.
  const [upcoming, rules] = await Promise.all([
    ctx.db.select({ id: postTargets.socialAccountId, n: count() }).from(postTargets)
      .where(and(eq(postTargets.workspaceId, ctx.workspaceId), notInArray(postTargets.status, ['cancelled', 'published', 'failed']), gt(postTargets.scheduledAt, new Date())))
      .groupBy(postTargets.socialAccountId),
    ctx.db.select({ id: dmRules.socialAccountId, n: count() }).from(dmRules)
      .where(and(eq(dmRules.workspaceId, ctx.workspaceId), eq(dmRules.active, true)))
      .groupBy(dmRules.socialAccountId)
  ])
  const upcomingBy = new Map(upcoming.map(r => [r.id, r.n]))
  const rulesBy = new Map(rules.map(r => [r.id, r.n]))
  return { items: rows.map(r => ({ ...toView(r), upcomingPosts: upcomingBy.get(r.id) ?? 0, activeRules: rulesBy.get(r.id) ?? 0 })) }
}

/** Revokes our access: tokens deleted, history kept; scheduled posts on it go back to draft (docs/blueprint/05 §8). */
export async function disconnectSocialAccount(ctx: WorkspaceContext, id: string) {
  assertAbility(ctx, 'accounts.manage')
  const [row] = await ctx.db.select().from(socialAccounts).where(and(eq(socialAccounts.id, id), eq(socialAccounts.workspaceId, ctx.workspaceId))).limit(1)
  if (!row || row.status === 'revoked') throw appError(404, 'Akun tidak ditemukan.', 'NOT_FOUND')
  await ctx.db.transaction(async (tx) => {
    await tx.update(socialAccounts).set({ status: 'revoked', accessTokenEnc: null, refreshTokenEnc: null, updatedAt: new Date() }).where(eq(socialAccounts.id, id))
    const paused = await tx.update(postTargets).set({ status: 'draft', updatedAt: new Date() })
      .where(and(eq(postTargets.workspaceId, ctx.workspaceId), eq(postTargets.socialAccountId, id), inArray(postTargets.status, ['scheduled', 'quota_deferred', 'needs_reauth', 'retrying'])))
      .returning({ jobId: postTargets.jobId })
    const jobIds = paused.map(p => p.jobId).filter((j): j is string => Boolean(j))
    if (jobIds.length) await tx.update(jobs).set({ status: 'cancelled', finishedAt: new Date() }).where(and(inArray(jobs.id, jobIds), eq(jobs.status, 'queued')))
    await recordAccountEvent(tx, { workspaceId: ctx.workspaceId, socialAccountId: id, platform: row.platform, kind: 'disconnected', actor: ctx.impersonatorId ? 'staff' : 'creator', username: row.username })
  })
  await recordAudit(ctx, { audience: 'creator', action: 'social_account.disconnect', workspaceId: ctx.workspaceId, targetType: 'social_account', targetId: id, metadata: { userId: ctx.userId, platform: row.platform } })
  await invalidateEntitlements(ctx.workspaceId, ctx.db)
  return { success: true }
}

/** Tokens are decrypted only here, right before an adapter call (docs/blueprint/16 §3). */
export function decryptAccount(row: typeof socialAccounts.$inferSelect): DecryptedSocialAccount {
  const accessToken = decrypt(row.accessTokenEnc, aad(row.id, row.platform))
  if (!accessToken) throw new ChannelError({ kind: 'auth', code: 'NO_TOKEN', message: 'Token missing or undecryptable' })
  return {
    id: row.id, platform: row.platform, externalId: row.externalId, accessToken,
    refreshToken: row.refreshTokenEnc ? decrypt(row.refreshTokenEnc, aad(row.id, row.platform)) || null : null,
    meta: row.meta
  }
}

/** Refresh this long before the token runs out (X tokens live 2 hours, TikTok's a day). */
const REFRESH_MARGIN_MS = 5 * 60_000

/**
 * Renews an account's token under a row lock and stores the result. Refresh tokens can be single-use (X, TikTok), so
 * two runs must never refresh the same account at once: the second waits for the lock, sees the new expiry and skips.
 * `force` refreshes even when the token is not near expiry (the hourly token.refresh job). Returns the fresh row.
 */
export async function refreshAccountToken(db: Database, accountId: string, opts: { force?: boolean, fetchImpl?: typeof fetch } = {}) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{ id: string }>(sql`select id from social_accounts where id = ${accountId} for update`)
    if (!locked.rows.length) return null
    const [row] = await tx.select().from(socialAccounts).where(eq(socialAccounts.id, accountId)).limit(1)
    if (!row || row.status !== 'active') return row ?? null
    const adapter = getAdapter(row.platform)
    if (!adapter?.oauth.refresh) return row
    if (!opts.force && (!row.tokenExpiresAt || row.tokenExpiresAt.getTime() > Date.now() + REFRESH_MARGIN_MS)) return row
    const account = decryptAccount(row)
    const next = await adapter.oauth.refresh({ accessToken: account.accessToken, refreshToken: account.refreshToken, tokenExpiresAt: row.tokenExpiresAt }, opts.fetchImpl ?? fetch)
    const [updated] = await tx.update(socialAccounts).set({
      accessTokenEnc: encrypt(next.accessToken, aad(row.id, row.platform)),
      refreshTokenEnc: next.refreshToken ? encrypt(next.refreshToken, aad(row.id, row.platform)) : row.refreshTokenEnc,
      tokenExpiresAt: next.tokenExpiresAt,
      updatedAt: new Date()
    }).where(eq(socialAccounts.id, row.id)).returning()
    return updated ?? row
  })
}

/** The account with a token that is good for at least a few more minutes (renewed first when it isn't). */
export async function freshAccount(db: Database, row: typeof socialAccounts.$inferSelect) {
  if (!row.tokenExpiresAt || row.tokenExpiresAt.getTime() > Date.now() + REFRESH_MARGIN_MS) return row
  if (!getAdapter(row.platform)?.oauth.refresh) return row
  return (await refreshAccountToken(db, row.id)) ?? row
}

/** Marks an account needs_reauth and pauses its targets; the caller notifies (deduped per day). Logged once per change. */
export async function markNeedsReauth(db: Executor, accountId: string, reason: ConnectionEventReason) {
  const [changed] = await db.update(socialAccounts).set({ status: 'needs_reauth', updatedAt: new Date() }).where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.status, 'active')))
    .returning({ workspaceId: socialAccounts.workspaceId, platform: socialAccounts.platform, username: socialAccounts.username })
  if (changed) await recordAccountEvent(db, { ...changed, socialAccountId: accountId, kind: 'needs_reauth', actor: 'system', reason })
  await db.update(postTargets).set({ status: 'needs_reauth', updatedAt: new Date() })
    .where(and(eq(postTargets.socialAccountId, accountId), inArray(postTargets.status, ['scheduled', 'retrying', 'quota_deferred'])))
}

/** Accounts whose token expires within N days (token.refresh fan-out). */
export async function accountsExpiringWithin(db: Executor, days: number) {
  return db.select({ id: socialAccounts.id, workspaceId: socialAccounts.workspaceId }).from(socialAccounts)
    .where(and(eq(socialAccounts.status, 'active'), lt(socialAccounts.tokenExpiresAt, sql`now() + make_interval(days => ${days})`)))
}

/**
 * TikTok's creator_info for the composer: the creator's name, who they may post to and whether comments, Duet and
 * Stitch can be turned on (TikTok asks apps to show these before every post).
 */
export async function tiktokCreatorInfo(ctx: WorkspaceContext, accountId: string) {
  assertAbility(ctx, 'posts.write')
  const [row] = await ctx.db.select().from(socialAccounts)
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.workspaceId, ctx.workspaceId), ne(socialAccounts.status, 'revoked'))).limit(1)
  if (!row || row.platform !== 'tiktok') throw appError(404, 'Akun TikTok tidak ditemukan.', 'NOT_FOUND')
  if (row.status !== 'active') throw appError(409, 'Akun TikTok ini perlu dihubungkan ulang dulu.', 'ACCOUNT_REAUTH_REQUIRED', { socialAccountId: row.id })
  const adapter = getAdapter('tiktok')
  if (!adapter?.creatorInfo) throw appError(503, 'TikTok sedang tidak bisa dihubungi. Coba lagi sebentar lagi.', 'SERVICE_UNAVAILABLE')
  try {
    const fresh = await freshAccount(ctx.db as Database, row)
    return await adapter.creatorInfo({ account: decryptAccount(fresh), fetch, log: ctx.log })
  } catch (error) {
    const detail = adapter.normalizeError(error)
    ctx.log.warn('channels.tiktok_creator_info_failed', { socialAccountId: row.id, kind: detail.kind, code: detail.code })
    if (detail.kind === 'auth') {
      await markNeedsReauth(ctx.db, row.id, 'creator_info')
      throw appError(409, 'Akun TikTok ini perlu dihubungkan ulang dulu.', 'ACCOUNT_REAUTH_REQUIRED', { socialAccountId: row.id })
    }
    if (detail.kind === 'quota') throw appError(429, 'Akun TikTok ini sudah mencapai batas posting hari ini. Jadwalkan untuk besok.', 'RATE_LIMITED')
    throw appError(502, 'TikTok sedang tidak bisa dihubungi. Coba lagi sebentar lagi.', 'SERVER_ERROR')
  }
}
