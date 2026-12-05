/**
 * State for one <HumanCheck> on a form: `captcha` (bind with v-model), `captchaReady` (submit may go: no site key, or
 * the widget answered), `captchaHeaders()` to send with the request, and `resetCaptcha()` after each attempt (an
 * answer works once; clearing it makes the widget fetch a new one).
 */
export function useHumanCheck() {
  const enabled = Boolean(useRuntimeConfig().public.turnstileSiteKey)
  const captcha = ref('')
  const captchaReady = computed(() => !enabled || Boolean(captcha.value))
  const captchaHeaders = (): Record<string, string> => (enabled && captcha.value ? { 'x-captcha-response': captcha.value } : {})
  function resetCaptcha() {
    captcha.value = ''
  }
  return { captcha, captchaReady, captchaHeaders, resetCaptcha }
}
