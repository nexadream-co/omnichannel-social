import { refreshCredentials } from '../core/credentials'
import { log } from '../core/log'

/**
 * Provider keys saved in the back office reach env() before any handler runs (server/core/credentials.ts). Built
 * assets skip it. If the database cannot be read, the request carries on with the keys it last had (or the env).
 */
export default defineEventHandler(async (event) => {
  if (event.path.startsWith('/_nuxt/') || event.path.startsWith('/__nuxt')) return
  try {
    await refreshCredentials()
  } catch (error) {
    log.warn('credentials.refresh_failed', { error })
  }
})
