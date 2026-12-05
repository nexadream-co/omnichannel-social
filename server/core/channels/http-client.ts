/** A failed call to a non-Meta platform API (TikTok, X, YouTube): the HTTP status, the parsed body and the headers. */
export class PlatformHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
    public readonly headers: Headers | null,
    message: string
  ) {
    super(message)
    this.name = 'PlatformHttpError'
  }

  /** The network never answered (DNS, reset, timeout). */
  get isNetwork() {
    return this.status === 0
  }
}

export interface HttpRequest {
  fetch: typeof fetch
  url: string
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  query?: Record<string, string | number | boolean | undefined | null>
  /** Sent as JSON, unless `form` or `raw` is given. */
  json?: unknown
  form?: Record<string, string | undefined>
  raw?: BodyInit
  bearer?: string
  headers?: Record<string, string>
  timeoutMs?: number
  /** Reads integers of 16+ digits as strings: TikTok sends post ids as int64 JSON numbers, which JSON.parse would round. */
  bigIntsAsStrings?: boolean
}

export interface HttpResponse<T> {
  status: number
  headers: Headers
  data: T
}

/** All TikTok / X / YouTube HTTP goes through here: timeouts, JSON parsing, one error type. */
export async function httpRequest<T>(request: HttpRequest): Promise<HttpResponse<T>> {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value !== undefined && value !== null) query.set(key, String(value))
  }
  const url = query.size ? `${request.url}${request.url.includes('?') ? '&' : '?'}${query}` : request.url
  const headers: Record<string, string> = { ...request.headers }
  if (request.bearer) headers.authorization = `Bearer ${request.bearer}`
  let body: BodyInit | undefined
  if (request.raw !== undefined) {
    body = request.raw
  } else if (request.form) {
    const form = new URLSearchParams()
    for (const [key, value] of Object.entries(request.form)) if (value !== undefined) form.set(key, value)
    body = form.toString()
    headers['content-type'] ??= 'application/x-www-form-urlencoded'
  } else if (request.json !== undefined) {
    body = JSON.stringify(request.json)
    headers['content-type'] ??= 'application/json; charset=UTF-8'
  }
  let response: Response
  try {
    response = await request.fetch(url, { method: request.method ?? (body ? 'POST' : 'GET'), headers, body, signal: AbortSignal.timeout(request.timeoutMs ?? 20_000) })
  } catch (error) {
    throw new PlatformHttpError(0, null, null, `Network error: ${(error as Error).message}`)
  }
  const text = await response.text()
  let data: unknown
  try {
    data = text ? JSON.parse(request.bigIntsAsStrings ? quoteBigInts(text) : text) : null
  } catch {
    data = text
  }
  if (!response.ok) throw new PlatformHttpError(response.status, data, response.headers, `HTTP ${response.status}`)
  return { status: response.status, headers: response.headers, data: data as T }
}

/** Wraps bare integer literals of 16+ digits (array items and object values) in quotes. */
export function quoteBigInts(json: string): string {
  return json.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"')
}

/** Seconds or an HTTP date in Retry-After, or an epoch-seconds reset header (X), as a Date. */
export function retryAfterFrom(headers: Headers | null, fallbackMs: number): Date {
  const retryAfter = headers?.get('retry-after')
  if (retryAfter) {
    const seconds = Number(retryAfter)
    if (Number.isFinite(seconds)) return new Date(Date.now() + seconds * 1000)
    const date = Date.parse(retryAfter)
    if (Number.isFinite(date)) return new Date(date)
  }
  const reset = Number(headers?.get('x-rate-limit-reset') ?? headers?.get('x-user-limit-24hour-reset'))
  if (Number.isFinite(reset) && reset > 0) return new Date(reset * 1000 + 30_000)
  return new Date(Date.now() + fallbackMs)
}

/** Basic auth header value for OAuth confidential clients. */
export function basicAuth(user: string, password: string): string {
  return `Basic ${Buffer.from(`${encodeURIComponent(user)}:${encodeURIComponent(password)}`).toString('base64')}`
}
