<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core'
/**
 * "Pasang Socialz di HP": on a phone browser (not yet installed), one card on Beranda. Android Chrome gets the
 * browser's own install prompt; iPhone Safari gets the two taps it needs. Closing it hides it on this device.
 * Shown only after the newcomer checklist is done, so it never adds a step to the first-post path.
 */
interface InstallPromptEvent extends Event { prompt: () => Promise<void>, userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

const { t } = useI18n()
const toast = useToast()
const dismissed = useLocalStorage('socialz-install-hint-dismissed', false)
const deferred = shallowRef<InstallPromptEvent | null>(null)
const ios = ref(false)
const ready = ref(false)

onMounted(() => {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  const phone = window.matchMedia('(pointer: coarse) and (max-width: 820px)').matches
  if (standalone || !phone) return
  ios.value = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent)
  ready.value = true
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred.value = event as InstallPromptEvent
  })
  window.addEventListener('appinstalled', () => {
    dismissed.value = true
    toast.add({ title: t('install.done'), icon: 'i-lucide-circle-check', color: 'success' })
  })
})

const visible = computed(() => ready.value && !dismissed.value && (ios.value || deferred.value))

async function install() {
  const event = deferred.value
  if (!event) return
  await event.prompt()
  const { outcome } = await event.userChoice
  deferred.value = null
  if (outcome === 'accepted') dismissed.value = true
}
</script>

<template>
  <div
    v-if="visible"
    class="flex items-start gap-3 rounded-2xl bg-default p-4 shadow-(--app-shadow-card) animate-card-in"
  >
    <img
      src="/icons/icon-192.png"
      alt=""
      class="size-11 shrink-0 rounded-xl"
    >
    <div class="min-w-0 flex-1">
      <p class="font-semibold text-highlighted">
        {{ t('install.title') }}
      </p>
      <p class="text-sm text-muted">
        <template v-if="ios">
          {{ t('install.iosBefore') }}
          <UIcon
            name="i-lucide-share"
            class="inline size-4 align-text-bottom text-primary"
            :aria-label="t('install.shareIcon')"
          />
          {{ t('install.iosAfter') }}
        </template>
        <template v-else>
          {{ t('install.body') }}
        </template>
      </p>
      <UButton
        v-if="!ios"
        icon="i-lucide-download"
        :label="t('install.action')"
        size="sm"
        class="mt-3 rounded-full"
        @click="install"
      />
    </div>
    <UButton
      icon="i-lucide-x"
      color="neutral"
      variant="ghost"
      size="sm"
      square
      :aria-label="t('common.close')"
      @click="dismissed = true"
    />
  </div>
</template>
