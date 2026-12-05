import { youtube as caps } from '../../../shared/channels/youtube'
import { env } from '../env'
import { ChannelError, type AdapterError, type ChannelAdapter, type PlatformPostState } from './adapter'
import { httpRequest, PlatformHttpError, retryAfterFrom } from './http-client'

/**
 * YouTube Data API v3 with Google OAuth (offline access), docs/PLATFORM-CONSTRAINTS.md. Shorts and regular videos: the
 * caption's first line becomes the title, the whole caption the description. Uploads are a resumable session (one call opens
 * it, one PUT streams the file from our media URL); the PUT is the step that makes the video, so it lives in publish.
 * Uploads share one daily quota per Google Cloud project: quotaExceeded waits for the reset at midnight Pacific.
 */
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']
const API = 'https://www.googleapis.com/youtube/v3'
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos'
const VERSION = 'v3'
const TITLE_MAX = 100

interface TokenResponse { access_token: string, refresh_token?: string, expires_in?: number, scope?: string }
interface Channel { id: string, snippet?: { title?: string, customUrl?: string, thumbnails?: { default?: { url?: string } } }, contentDetails?: { relatedPlaylists?: { uploads?: string } } }

async function token(fetchImpl: typeof fetch, form: Record<string, string>) {
  const config = env()
  const { data } = await httpRequest<TokenResponse>({ fetch: fetchImpl, url: 'https://oauth2.googleapis.com/token', method: 'POST', form: { client_id: config.YOUTUBE_CLIENT_ID, client_secret: config.YOUTUBE_CLIENT_SECRET, ...form } })
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    tokenExpiresAt: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
    scopes: (data.scope ?? SCOPES.join(' ')).split(' ').filter(Boolean)
  }
}

/** Opens Shorts and regular videos alike. */
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`

/** YouTube refuses < and > in titles and descriptions. */
const clean = (text: string) => text.replace(/[<>]/g, '')

/** First non-empty line of the caption, at most 100 characters; YouTube needs a title. */
export function youtubeTitle(caption: string): string {
  const line = clean(caption).split('\n').map(l => l.trim()).find(Boolean) ?? ''
  const chars = [...line]
  if (!chars.length) return 'Shorts'
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join('')}…` : line
}

/** The next quota reset: midnight Pacific time, taken as 08:05 UTC (an hour late during daylight saving, never early). */
function nextQuotaReset(now = new Date()): Date {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 5))
  if (reset <= now) reset.setUTCDate(reset.getUTCDate() + 1)
  return reset
}

export function classifyYouTubeError(error: unknown): AdapterError {
  if (error instanceof ChannelError) return error.detail
  if (!(error instanceof PlatformHttpError)) return { kind: 'transient', message: error instanceof Error ? error.message : String(error) }
  const body = error.body as { error?: string | { code?: number, message?: string, errors?: { reason?: string }[] }, error_description?: string } | null
  const detail = typeof body?.error === 'object' ? body.error : undefined
  const reason = detail?.errors?.[0]?.reason ?? (typeof body?.error === 'string' ? body.error : undefined)
  const base = { code: reason, message: detail?.message ?? body?.error_description ?? error.message }
  if (reason === 'quotaExceeded' || reason === 'uploadLimitExceeded' || reason === 'dailyLimitExceeded') return { ...base, kind: 'quota', retryAfter: nextQuotaReset() }
  if (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded' || error.status === 429) return { ...base, kind: 'rate_limit', retryAfter: retryAfterFrom(error.headers, 15 * 60_000) }
  if (error.isNetwork || error.status >= 500 || reason === 'backendError') return { ...base, kind: 'transient' }
  if (error.status === 401 || reason === 'invalid_grant' || reason === 'authError' || reason === 'insufficientPermissions' || reason === 'youtubeSignupRequired') return { ...base, kind: 'auth' }
  if (error.status === 400 || error.status === 403) return { ...base, kind: 'validation' }
  return { ...base, kind: 'permanent' }
}

export const youtubeAdapter: ChannelAdapter = {
  caps,
  apiVersion: VERSION,
  isConfigured: () => Boolean(env().YOUTUBE_CLIENT_ID && env().YOUTUBE_CLIENT_SECRET),

  oauth: {
    authorizeUrl(state, redirectUri) {
      const params = new URLSearchParams({
        client_id: env().YOUTUBE_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
        access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state
      })
      return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
    },
    async exchange(code, redirectUri, fetchImpl) {
      const tokens = await token(fetchImpl, { code, grant_type: 'authorization_code', redirect_uri: redirectUri })
      const { data } = await httpRequest<{ items?: Channel[] }>({ fetch: fetchImpl, url: `${API}/channels`, query: { part: 'snippet,contentDetails', mine: 'true' }, bearer: tokens.accessToken })
      // A Google account without a channel returns no items: the callback says "no accounts to connect".
      return (data.items ?? []).map(channel => ({
        externalId: channel.id,
        username: channel.snippet?.customUrl ?? channel.snippet?.title ?? null,
        avatarUrl: channel.snippet?.thumbnails?.default?.url ?? null,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.tokenExpiresAt,
        scopes: tokens.scopes,
        meta: { title: channel.snippet?.title ?? null, uploadsPlaylistId: channel.contentDetails?.relatedPlaylists?.uploads ?? null }
      }))
    },
    async refresh(current, fetchImpl) {
      if (!current.refreshToken) throw new ChannelError({ kind: 'auth', code: 'NO_REFRESH_TOKEN', message: 'YouTube refresh token missing' })
      const tokens = await token(fetchImpl, { grant_type: 'refresh_token', refresh_token: current.refreshToken })
      return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? current.refreshToken, tokenExpiresAt: tokens.tokenExpiresAt }
    }
  },

  async prepare() {
    return { ready: true }
  },

  async checkStatus() {
    return 'ready'
  },

  async publish(c, t) {
    const video = t.media[0]
    if (!video) throw new ChannelError({ kind: 'validation', code: 'NO_MEDIA', message: 'YouTube post without a video' })
    let source: Response
    try {
      source = await c.fetch(video.url, { signal: AbortSignal.timeout(30_000) })
    } catch (error) {
      throw new ChannelError({ kind: 'transient', code: 'MEDIA_DOWNLOAD', message: `Could not read media: ${(error as Error).message}` })
    }
    if (!source.ok || !source.body) throw new ChannelError({ kind: 'transient', code: 'MEDIA_DOWNLOAD', message: `Media URL answered ${source.status}` })
    const length = source.headers.get('content-length')
    const type = source.headers.get('content-type')?.split(';')[0] || 'video/mp4'
    // Opening the session creates nothing on the channel yet; an error here is a definite "not posted".
    const session = await httpRequest<unknown>({
      fetch: c.fetch, url: UPLOAD, method: 'POST', bearer: c.account.accessToken,
      query: { uploadType: 'resumable', part: 'snippet,status' },
      headers: { 'x-upload-content-type': type, ...(length ? { 'x-upload-content-length': length } : {}) },
      json: {
        snippet: { title: youtubeTitle(t.caption), description: clean(t.caption).slice(0, 5000), categoryId: '22' },
        status: { privacyStatus: 'public', selfDeclaredMadeForKids: false }
      }
    })
    const location = session.headers.get('location')
    if (!location) throw new ChannelError({ kind: 'transient', code: 'NO_UPLOAD_URL', message: 'YouTube opened no upload session' })
    let response: Response
    try {
      response = await c.fetch(location, {
        method: 'PUT',
        headers: { 'content-type': type, ...(length ? { 'content-length': length } : {}) },
        body: source.body,
        duplex: 'half',
        signal: AbortSignal.timeout(10 * 60_000)
      } as RequestInit & { duplex: 'half' })
    } catch (error) {
      // The upload may have completed: the pipeline reconciles instead of uploading again.
      throw new ChannelError({ kind: 'transient', code: 'UPLOAD_LOST', message: `Upload connection lost: ${(error as Error).message}` })
    }
    const text = await response.text()
    let body: { id?: string } | null
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = null
    }
    if (!response.ok) throw new PlatformHttpError(response.status, body, response.headers, `HTTP ${response.status}`)
    if (!body?.id) throw new ChannelError({ kind: 'transient', code: 'NO_VIDEO_ID', message: 'YouTube returned no video id' })
    return { externalId: body.id, permalink: t.format === 'reel' ? `https://www.youtube.com/shorts/${body.id}` : watchUrl(body.id) }
  },

  async findRecent(c, since) {
    const playlist = typeof c.account.meta.uploadsPlaylistId === 'string' && c.account.meta.uploadsPlaylistId ? c.account.meta.uploadsPlaylistId : `UU${c.account.externalId.slice(2)}`
    const { data } = await httpRequest<{ items?: { snippet?: { publishedAt?: string, description?: string, resourceId?: { videoId?: string } } }[] }>({
      fetch: c.fetch, url: `${API}/playlistItems`, query: { part: 'snippet', playlistId: playlist, maxResults: 10 }, bearer: c.account.accessToken
    })
    return (data.items ?? [])
      .filter(item => item.snippet?.resourceId?.videoId)
      .map(item => ({ externalId: item.snippet!.resourceId!.videoId!, caption: item.snippet?.description ?? '', ts: new Date(item.snippet?.publishedAt ?? 0), permalink: watchUrl(item.snippet!.resourceId!.videoId!) }))
      .filter(item => item.ts >= since)
  },

  async fetchPostStates(c, externalIds) {
    const rows: PlatformPostState[] = []
    for (let i = 0; i < externalIds.length; i += 50) {
      const batch = externalIds.slice(i, i + 50)
      const { data } = await httpRequest<{ items?: { id: string, snippet?: { description?: string }, statistics?: Record<string, string> }[] }>({
        fetch: c.fetch, url: `${API}/videos`, query: { part: 'snippet,statistics', id: batch.join(',') }, bearer: c.account.accessToken
      })
      const found = new Map((data.items ?? []).map(v => [v.id, v]))
      for (const id of batch) {
        const video = found.get(id)
        const n = (key: string) => Number(video?.statistics?.[key] ?? 0)
        rows.push(video
          ? { externalId: id, caption: video.snippet?.description ?? null, permalink: watchUrl(id), metrics: { views: n('viewCount'), likes: n('likeCount'), comments: n('commentCount') } }
          : { externalId: id, removed: true as const })
      }
    }
    return rows
  },

  normalizeError: classifyYouTubeError
}
