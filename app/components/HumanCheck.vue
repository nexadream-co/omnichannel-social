<script setup lang="ts">
/**
 * Cloudflare Turnstile widget: the "are you human" check on public forms that can send email (sign-in, sign-up,
 * password reset, resend verification, contact). v-model holds the one-time answer the form sends in the
 * `x-captcha-response` header (useHumanCheck). Renders nothing when no site key is configured, and the server skips
 * the check then too. An answer works only once: clearing v-model after a submit asks the widget for a fresh one.
 */
const props = defineProps<{ action: string }>()
const token = defineModel<string>({ default: '' })

const authOptions = useAuthOptions()
const colorMode = useColorMode()
const { locale } = useI18n()
const siteKey = authOptions.siteKey
const el = useTemplateRef<HTMLDivElement>('el')
let widgetId: string | undefined
// The answer the widget gave last; cleared by the widget itself on expiry or error, so only a form clearing it resets.
let answered = false

interface Turnstile {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
type TurnstileWindow = Window & { turnstile?: Turnstile, __turnstileLoad?: Promise<Turnstile> }

function loadTurnstile(): Promise<Turnstile> {
  const w = window as TurnstileWindow
  if (w.turnstile) return Promise.resolve(w.turnstile)
  w.__turnstileLoad ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.defer = true
    script.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error('turnstile missing')))
    script.onerror = () => {
      w.__turnstileLoad = undefined
      reject(new Error('turnstile failed to load'))
    }
    document.head.appendChild(script)
  })
  return w.__turnstileLoad
}

const failed = ref(false)
onMounted(async () => {
  await authOptions.load()
  await nextTick()
  if (!siteKey.value || !el.value) return
  try {
    const turnstile = await loadTurnstile()
    if (!el.value) return
    widgetId = turnstile.render(el.value, {
      'sitekey': siteKey.value,
      'action': props.action,
      'theme': colorMode.value === 'dark' ? 'dark' : 'light',
      'language': locale.value,
      'size': 'flexible',
      'callback': (answer: string) => {
        failed.value = false
        answered = true
        token.value = answer
      },
      'expired-callback': () => {
        answered = false
        token.value = ''
      },
      'error-callback': () => {
        answered = false
        token.value = ''
        failed.value = true
      }
    })
  } catch {
    failed.value = true
  }
})
onBeforeUnmount(() => {
  const turnstile = (window as TurnstileWindow).turnstile
  if (widgetId && turnstile) turnstile.remove(widgetId)
})

watch(token, (value) => {
  if (value || !answered) return
  answered = false
  const turnstile = (window as TurnstileWindow).turnstile
  if (widgetId && turnstile) turnstile.reset(widgetId)
})
</script>

<template>
  <div
    v-if="siteKey"
    class="space-y-1"
  >
    <div
      ref="el"
      class="min-h-[65px]"
    />
    <p
      v-if="failed"
      class="text-xs text-error"
    >
      {{ $t('humanCheck.failed') }}
    </p>
  </div>
</template>
