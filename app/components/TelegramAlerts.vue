<script setup lang="ts">
import { useEventListener } from '@vueuse/core'

/**
 * Pengaturan → "Kabar penting lewat Telegram": one button opens the bot, the creator taps Start, and the card turns
 * green on its own (it checks again when the tab regains focus). Hidden while the platform has no bot configured.
 */
interface TelegramStatus { available: boolean, linked: boolean, username: string | null }

const { t } = useI18n()
const toast = useToast()
const status = ref<TelegramStatus | null>(null)
const opening = ref(false)
const waiting = ref(false)

async function load() {
  status.value = await apiFetch<TelegramStatus>('/api/app/me/telegram').catch(() => null)
  if (status.value?.linked && waiting.value) {
    waiting.value = false
    toast.add({ title: t('telegram.linked'), icon: 'i-lucide-circle-check', color: 'success' })
  }
}
onMounted(load)
useEventListener('focus', () => {
  if (waiting.value) void load()
})

async function connect() {
  opening.value = true
  // Open the window inside the click, so phone browsers don't block it, then point it at the bot.
  const popup = window.open('', '_blank')
  try {
    const { url } = await apiFetch<{ url: string }>('/api/app/me/telegram', { method: 'POST' })
    if (popup) popup.location.href = url
    else window.location.href = url
    waiting.value = true
  } catch (caught) {
    popup?.close()
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    opening.value = false
  }
}

async function disconnect() {
  try {
    status.value = await apiFetch<TelegramStatus>('/api/app/me/telegram', { method: 'DELETE' })
    toast.add({ title: t('telegram.unlinked'), icon: 'i-lucide-bell-off' })
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  }
}
</script>

<template>
  <UCard v-if="status?.available">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
      <span
        class="grid size-11 shrink-0 place-items-center rounded-2xl"
        :class="status.linked ? 'bg-success/10 text-success' : 'bg-primary/10 text-primary'"
      >
        <UIcon
          :name="status.linked ? 'i-lucide-bell-ring' : 'i-lucide-send'"
          class="size-6"
        />
      </span>
      <div class="min-w-0 flex-1">
        <h2 class="font-semibold text-highlighted">
          {{ t('telegram.title') }}
        </h2>
        <p class="text-sm text-muted">
          {{ status.linked ? t('telegram.linkedAs', { name: status.username ? `@${status.username}` : 'Telegram' }) : t('telegram.hint') }}
        </p>
        <p
          v-if="waiting && !status.linked"
          class="mt-1 flex items-center gap-1.5 text-sm text-primary"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-4 motion-safe:animate-spin"
          />
          {{ t('telegram.waiting') }}
          <button
            type="button"
            class="font-medium underline underline-offset-2"
            @click="load"
          >
            {{ t('telegram.check') }}
          </button>
        </p>
      </div>
      <UButton
        v-if="status.linked"
        :label="t('telegram.disconnect')"
        color="neutral"
        variant="soft"
        class="rounded-full"
        @click="disconnect"
      />
      <UButton
        v-else
        icon="i-lucide-send"
        :label="t('telegram.connect')"
        :loading="opening"
        class="rounded-full"
        @click="connect"
      />
    </div>
  </UCard>
</template>
