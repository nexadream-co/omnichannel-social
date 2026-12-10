export interface AuthOptions { providers: ('google' | 'facebook')[], turnstileSiteKey: string }

/**
 * Which sign-in buttons to show and the Turnstile site key. They come from admin → Integrasi (or the env), so they
 * are read from the server once per visit instead of being baked into the build.
 */
export function useAuthOptions() {
  const options = useState<AuthOptions | null>('auth-options', () => null)
  const pending = useState<boolean>('auth-options:pending', () => false)
  async function load(): Promise<AuthOptions> {
    if (options.value) return options.value
    if (!pending.value) {
      pending.value = true
      try {
        options.value = await apiFetch<AuthOptions>('/api/public/auth-options')
      } catch {
        options.value = { providers: [], turnstileSiteKey: '' }
      } finally {
        pending.value = false
      }
    }
    while (!options.value) await new Promise(resolve => setTimeout(resolve, 50))
    return options.value
  }
  if (import.meta.client && !options.value) void load()
  return {
    options,
    load,
    google: computed(() => options.value?.providers.includes('google') ?? false),
    facebook: computed(() => options.value?.providers.includes('facebook') ?? false),
    siteKey: computed(() => options.value?.turnstileSiteKey ?? '')
  }
}
