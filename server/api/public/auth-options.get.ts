import { publicAuthOptions } from '../../core/credentials'
import { env } from '../../core/env'

/** Sign-in buttons and the Turnstile site key (public values only). Short cache: an admin change shows within a minute. */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'public, max-age=30')
  return publicAuthOptions(env())
})
