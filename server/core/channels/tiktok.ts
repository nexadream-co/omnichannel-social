import { tiktok as caps } from '../../../shared/channels/tiktok'
import type { TikTokCreatorInfo, TikTokPrivacy } from '../../../shared/channels/types'
import { env } from '../env'
import { ChannelError, type AdapterCtx, type AdapterError, type ChannelAdapter, type ResolvedTarget } from './adapter'
import { httpRequest, PlatformHttpError, retryAfterFrom } from './http-client'

/**
 * TikTok Login Kit + Content Posting API (Direct Post), docs/PLATFORM-CONSTRAINTS.md. TikTok pulls the media from our
 * public media URL (PULL_FROM_URL), so the media domain must be verified in the TikTok developer portal.
 * Publishing is asynchronous: `publish` returns TikTok's publish_id as a receipt, `finishPublish` confirms it.
 */
const SCOPES = ['user.info.basic', 'user.info.profile', 'video.publish', 'video.list']
const API = 'https://open.tiktokapis.com/v2'
const VERSION = 'v2'
/** Before TikTok audits the app every post is private; the receipt for a post TikTok gives no public id for. */
const RECEIPT_ID_PREFIX = 'publish:'
const PRIVACY: TikTokPrivacy[] = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY']

interface Envelope<T> { data?: T, error?: { code?: string, message?: string, log_id?: string } }
interface TokenResponse { access_token?: string, expires_in?: number, open_id?: string, refresh_token?: string, refresh_expires_in?: number, scope?: string, error?: string, error_description?: string, log_id?: string }
interface Video { id: string, title?: string, video_description?: string, create_time?: number, share_url?: string, view_count?: number, like_count?: number, comment_count?: number, share_count?: number }

/** TikTok answers HTTP 200 with `error.code: "ok"` on success; anything else is an error even on 200. */
async function api<T>(c: { fetch: typeof fetch, token: string }, path: string, init: { method?: 'GET' | 'POST', query?: Record<string, string | number>, json?: unknown } = {}): Promise<T> {
  const response = await httpRequest<Envelope<T>>({ fetch: c.fetch, url: `${API}${path}`, method: init.method ?? 'POST', query: init.query, json: init.json ?? (init.method === 'GET' ? undefined : {}), bearer: c.token, bigIntsAsStrings: true })
  const code = response.data.error?.code
  if (code && code !== 'ok') throw new PlatformHttpError(response.status, response.data, response.headers, response.data.error?.message ?? code)
  return response.data.data as T
}

const ctxOf = (c: AdapterCtx) => ({ fetch: c.fetch, token: c.account.accessToken })

async function token(fetchImpl: typeof fetch, form: Record<string, string>) {
  const config = env()
  const response = await httpRequest<TokenResponse>({ fetch: fetchImpl, url: `${API}/oauth/token/`, method: 'POST', form: { client_key: config.TIKTOK_CLIENT_KEY, client_secret: config.TIKTOK_CLIENT_SECRET, ...form } })
  const body = response.data
  if (body.error || !body.access_token) throw new PlatformHttpError(400, body, response.headers, body.error_description ?? body.error ?? 'Token exchange failed')
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    tokenExpiresAt: new Date(Date.now() + (body.expires_in ?? 86_400) * 1000),
    openId: body.open_id ?? '',
    scopes: (body.scope ?? SCOPES.join(',')).split(',').map(s => s.trim()).filter(Boolean)
  }
}

/** The caption's first line, cut to `max` characters (TikTok photo titles are at most 90). */
function firstLine(caption: string, max: number): string {
  const line = caption.split('\n').map(l => l.trim()).find(Boolean) ?? ''
  const chars = [...line]
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : line
}

function permalink(username: unknown, kind: string, id: string): string | undefined {
  if (typeof username !== 'string' || !username || !/^\d+$/.test(id)) return undefined
  return `https://www.tiktok.com/@${username}/${kind === 'p' ? 'photo' : 'video'}/${id}`
}

const ERROR_KIND: Record<string, AdapterError['kind']> = {
  access_token_invalid: 'auth',
  scope_not_authorized: 'auth',
  scope_permission_missed: 'auth',
  invalid_grant: 'auth',
  rate_limit_exceeded: 'rate_limit',
  spam_risk_too_many_posts: 'quota',
  spam_risk_too_many_pending_share: 'quota',
  reached_active_user_cap: 'quota',
  spam_risk_user_banned_from_posting: 'permanent',
  url_ownership_unverified: 'permanent',
  privacy_level_option_mismatch: 'validation',
  unaudited_client_can_only_post_to_private_accounts: 'validation',
  invalid_params: 'validation',
  file_format_check_failed: 'validation',
  duration_check_failed: 'validation',
  frame_rate_check_failed: 'validation',
  picture_size_check_failed: 'validation',
  video_pull_failed: 'transient',
  photo_pull_failed: 'transient',
  internal_error: 'transient'
}

export function classifyTikTokError(error: unknown): AdapterError {
  if (error instanceof ChannelError) return error.detail
  if (!(error instanceof PlatformHttpError)) return { kind: 'transient', message: error instanceof Error ? error.message : String(error) }
  // Two shapes: API calls send `error: { code, message, log_id }`, the token endpoint `error: "<code>"` + `error_description`.
  const body = error.body as { error?: string | { code?: string, message?: string, log_id?: string }, error_description?: string, log_id?: string } | null
  const nested = body && typeof body.error === 'object' ? body.error : undefined
  const code = nested?.code ?? (typeof body?.error === 'string' ? body.error : undefined)
  const message = nested?.message || body?.error_description || error.message
  const base = { code, message, fbtraceId: nested?.log_id ?? body?.log_id ?? undefined }
  const kind = code ? ERROR_KIND[code] : undefined
  if (kind === 'rate_limit') return { ...base, kind, retryAfter: retryAfterFrom(error.headers, 60_000) }
  if (kind === 'quota') return { ...base, kind, retryAfter: new Date(Date.now() + 6 * 3_600_000) }
  if (kind) return { ...base, kind }
  if (error.isNetwork || error.status >= 500) return { ...base, kind: 'transient' }
  if (error.status === 401) return { ...base, kind: 'auth' }
  if (error.status === 429) return { ...base, kind: 'rate_limit', retryAfter: retryAfterFrom(error.headers, 60_000) }
  if (error.status === 400 || error.status === 403) return { ...base, kind: 'validation' }
  return { ...base, kind: 'permanent' }
}

/** TikTok's own words for why processing failed → our error kinds (a failed post never went out). */
function failReason(reason: string | undefined): AdapterError {
  const code = reason ?? 'unknown'
  const kind = ERROR_KIND[code] ?? (/pull|download|internal/.test(code) ? 'transient' : 'validation')
  return { kind: kind === 'transient' ? 'permanent' : kind, code: `TIKTOK_${code.toUpperCase()}`, message: `TikTok could not publish: ${code}` }
}

async function creatorInfo(c: AdapterCtx): Promise<TikTokCreatorInfo> {
  const info = await api<{ creator_nickname?: string, creator_username?: string, creator_avatar_url?: string, privacy_level_options?: string[], comment_disabled?: boolean, duet_disabled?: boolean, stitch_disabled?: boolean, max_video_post_duration_sec?: number }>(ctxOf(c), '/post/publish/creator_info/query/')
  return {
    nickname: info.creator_nickname ?? '',
    username: info.creator_username ?? null,
    avatarUrl: info.creator_avatar_url ?? null,
    privacyOptions: (info.privacy_level_options ?? []).filter((p): p is TikTokPrivacy => PRIVACY.includes(p as TikTokPrivacy)),
    commentDisabled: Boolean(info.comment_disabled),
    duetDisabled: Boolean(info.duet_disabled),
    stitchDisabled: Boolean(info.stitch_disabled),
    maxVideoSec: info.max_video_post_duration_sec ?? null
  }
}

export const tiktokAdapter: ChannelAdapter = {
  caps,
  apiVersion: VERSION,
  isConfigured: () => Boolean(env().TIKTOK_CLIENT_KEY && env().TIKTOK_CLIENT_SECRET),

  oauth: {
    authorizeUrl(state, redirectUri) {
      const params = new URLSearchParams({ client_key: env().TIKTOK_CLIENT_KEY, scope: SCOPES.join(','), response_type: 'code', redirect_uri: redirectUri, state })
      return `https://www.tiktok.com/v2/auth/authorize/?${params}`
    },
    async exchange(code, redirectUri, fetchImpl) {
      const tokens = await token(fetchImpl, { code, grant_type: 'authorization_code', redirect_uri: redirectUri })
      const user = await api<{ user?: { open_id?: string, display_name?: string, username?: string, avatar_url?: string } }>({ fetch: fetchImpl, token: tokens.accessToken }, '/user/info/', { method: 'GET', query: { fields: 'open_id,display_name,username,avatar_url' } })
      const externalId = user.user?.open_id ?? tokens.openId
      if (!externalId) throw new ChannelError({ kind: 'permanent', code: 'NO_OPEN_ID', message: 'TikTok returned no open_id' })
      return [{
        externalId,
        username: user.user?.username ?? user.user?.display_name ?? null,
        avatarUrl: user.user?.avatar_url ?? null,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.tokenExpiresAt,
        scopes: tokens.scopes,
        meta: { username: user.user?.username ?? null, displayName: user.user?.display_name ?? null }
      }]
    },
    async refresh(current, fetchImpl) {
      if (!current.refreshToken) throw new ChannelError({ kind: 'auth', code: 'NO_REFRESH_TOKEN', message: 'TikTok refresh token missing' })
      const tokens = await token(fetchImpl, { grant_type: 'refresh_token', refresh_token: current.refreshToken })
      return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? current.refreshToken, tokenExpiresAt: tokens.tokenExpiresAt }
    }
  },

  creatorInfo,

  /** TikTok wants creator_info asked right before each post; the creator's choice must still be on offer. */
  async prepare(c, t: ResolvedTarget) {
    const info = await creatorInfo(c)
    const privacy = t.options.tiktok?.privacy
    if (!privacy || !info.privacyOptions.includes(privacy)) {
      throw new ChannelError({ kind: 'validation', code: 'PRIVACY_NOT_ALLOWED', message: `Privacy ${privacy ?? '(none)'} is not offered to this creator (${info.privacyOptions.join(', ')})` })
    }
    return { ready: true }
  },

  async checkStatus() {
    return 'ready'
  },

  async publish(c, t) {
    const options = t.options.tiktok ?? {}
    const disclose = Boolean(options.disclose)
    const common = {
      privacy_level: options.privacy,
      disable_comment: !options.allowComments,
      brand_content_toggle: disclose && Boolean(options.brandedContent),
      brand_organic_toggle: disclose && Boolean(options.yourBrand)
    }
    if (t.format === 'reel') {
      const video = t.media[0]
      if (!video) throw new ChannelError({ kind: 'validation', code: 'NO_MEDIA', message: 'Video post without a video' })
      const result = await api<{ publish_id: string }>(ctxOf(c), '/post/publish/video/init/', {
        json: {
          post_info: {
            ...common,
            title: t.caption,
            disable_duet: !options.allowDuet,
            disable_stitch: !options.allowStitch,
            is_aigc: false,
            ...(video.coverMs != null ? { video_cover_timestamp_ms: Math.max(0, Math.round(video.coverMs)) } : {})
          },
          source_info: { source: 'PULL_FROM_URL', video_url: video.url }
        }
      })
      return { receipt: `v:${result.publish_id}` }
    }
    const result = await api<{ publish_id: string }>(ctxOf(c), '/post/publish/content/init/', {
      json: {
        post_info: { ...common, title: firstLine(t.caption, 90), description: t.caption, auto_add_music: true },
        source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: t.media.map(m => m.url) },
        post_mode: 'DIRECT_POST',
        media_type: 'PHOTO'
      }
    })
    return { receipt: `p:${result.publish_id}` }
  },

  async finishPublish(c, receipt) {
    const [kind, publishId] = receipt.includes(':') ? [receipt.slice(0, 1), receipt.slice(2)] : ['v', receipt]
    const status = await api<{ status?: string, fail_reason?: string, publicaly_available_post_id?: (string | number)[] }>(ctxOf(c), '/post/publish/status/fetch/', { json: { publish_id: publishId } })
    if (status.status === 'FAILED') return failReason(status.fail_reason)
    if (status.status !== 'PUBLISH_COMPLETE') return 'pending'
    const postId = status.publicaly_available_post_id?.[0]
    // Private posts (every post before TikTok's audit) get no public id: keep the receipt so the post is still ours.
    if (postId === undefined) return { externalId: `${RECEIPT_ID_PREFIX}${publishId}` }
    const id = String(postId)
    return { externalId: id, permalink: permalink(c.account.meta.username, kind!, id) }
  },

  async findRecent(c, since) {
    const result = await api<{ videos?: Video[] }>(ctxOf(c), '/video/list/', { query: { fields: 'id,title,video_description,create_time,share_url' }, json: { max_count: 20 } })
    return (result.videos ?? [])
      .map(v => ({ externalId: v.id, caption: v.video_description || v.title || '', ts: new Date((v.create_time ?? 0) * 1000), permalink: v.share_url }))
      .filter(v => v.ts >= since)
  },

  async fetchPostStates(c, externalIds) {
    // Receipts of private posts can't be looked up: leave them out rather than call them removed.
    const ids = externalIds.filter(id => !id.startsWith(RECEIPT_ID_PREFIX))
    const rows = []
    for (let i = 0; i < ids.length; i += 20) {
      const batch = ids.slice(i, i + 20)
      const result = await api<{ videos?: Video[] }>(ctxOf(c), '/video/query/', {
        query: { fields: 'id,title,video_description,share_url,view_count,like_count,comment_count,share_count' },
        json: { filters: { video_ids: batch } }
      })
      const found = new Map((result.videos ?? []).map(v => [v.id, v]))
      for (const id of batch) {
        const video = found.get(id)
        rows.push(video
          ? { externalId: id, caption: video.video_description ?? video.title ?? null, permalink: video.share_url ?? null, metrics: { views: video.view_count ?? 0, likes: video.like_count ?? 0, comments: video.comment_count ?? 0, shares: video.share_count ?? 0 } }
          : { externalId: id, removed: true as const })
      }
    }
    return rows
  },

  normalizeError: classifyTikTokError
}
