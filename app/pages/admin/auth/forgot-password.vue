<script setup lang="ts">
import { z } from 'zod'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Lupa kata sandi' })

const auth = useStaffAuth()
const { captcha, captchaReady, captchaHeaders, resetCaptcha } = useHumanCheck()
const schema = z.object({ email: z.email('Format email tidak valid.') })
const state = reactive({ email: '' })
const loading = ref(false)
const sent = ref(false)
const captchaError = ref(false)

async function onSubmit() {
  loading.value = true
  const result = await auth.requestPasswordReset(state.email, captchaHeaders())
  loading.value = false
  resetCaptcha()
  // Same answer whether or not the email exists; only a failed human check is reported.
  if (!result.ok && result.code === 'CAPTCHA_FAILED') captchaError.value = true
  else sent.value = true
}
</script>

<template>
  <UCard>
    <div class="space-y-6">
      <h1 class="text-xl font-semibold text-highlighted">
        Lupa kata sandi
      </h1>
      <UAlert
        v-if="captchaError && !sent"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="Pemeriksaan keamanan gagal. Muat ulang halaman lalu coba lagi."
      />
      <UAlert
        v-if="sent"
        color="success"
        variant="subtle"
        icon="i-lucide-mail-check"
        title="Kalau email itu terdaftar, tautan sudah kami kirim."
      />
      <UForm
        v-else
        :schema="schema"
        :state="state"
        class="space-y-4"
        @submit="onSubmit"
      >
        <UFormField
          label="Email"
          name="email"
        >
          <UInput
            v-model="state.email"
            type="email"
            autocomplete="email"
            class="w-full"
            size="lg"
          />
        </UFormField>
        <HumanCheck
          v-model="captcha"
          action="admin_forgot_password"
        />
        <UButton
          type="submit"
          :disabled="!captchaReady"
          block
          size="lg"
          :loading="loading"
          label="Kirim tautan"
        />
      </UForm>
      <UButton
        to="/admin/auth/login"
        variant="link"
        icon="i-lucide-arrow-left"
        label="Kembali"
        class="px-0"
      />
    </div>
  </UCard>
</template>
