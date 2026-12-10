<script setup lang="ts">
/**
 * "Lanjutkan dengan Google / Facebook" above the email form, for the providers configured in admin → Integrasi.
 * Draws nothing (not even the "atau" line) when none is.
 */
const props = defineProps<{ redirect: string }>()
const emit = defineEmits<{ start: [] }>()
const { t } = useI18n()
const auth = useCreatorAuth()
const { google, facebook } = useAuthOptions()
const busy = ref<'google' | 'facebook' | null>(null)

async function go(provider: 'google' | 'facebook') {
  busy.value = provider
  emit('start')
  try {
    await auth.signInWithSocial(provider, props.redirect)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <template v-if="google || facebook">
    <div class="space-y-2">
      <UButton
        v-if="google"
        block
        color="neutral"
        variant="outline"
        icon="i-simple-icons-google"
        size="lg"
        :loading="busy === 'google'"
        :label="t('auth.googleButton')"
        @click="go('google')"
      />
      <UButton
        v-if="facebook"
        block
        color="neutral"
        variant="outline"
        icon="i-simple-icons-facebook"
        size="lg"
        :loading="busy === 'facebook'"
        :label="t('auth.facebookButton')"
        :ui="{ leadingIcon: 'text-[#1877F2]' }"
        @click="go('facebook')"
      />
    </div>
    <USeparator :label="t('common.or')" />
  </template>
</template>
