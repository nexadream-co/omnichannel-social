/**
 * State for one <HumanCheck> on a form: `captcha` (bind with v-model), `captchaReady` (submit may go: no site key, or
 * the widget answered), `captchaHeaders()` to send with the request, and `resetCaptcha()` after each attempt (an
 * answer works once; clearing it makes the widget fetch a new one).
 */
export function useHumanCheck() {
  const { siteKey, options } = useAuthOptions()
  const captcha = ref('')
  // Until the options arrive the form waits, so a submit never goes out without the answer the server asks for.
  const captchaReady = computed(() => Boolean(options.value) && (!siteKey.value || Boolean(captcha.value)))
  const captchaHeaders = (): Record<string, string> => (siteKey.value && captcha.value ? { 'x-captcha-response': captcha.value } : {})
  function resetCaptcha() {
    captcha.value = ''
  }
  return { captcha, captchaReady, captchaHeaders, resetCaptcha }
}
