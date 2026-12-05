<script setup lang="ts">
/**
 * Light / device / dark as three small icon buttons, for the public footer (the header keeps only language and sign-in).
 * The choice renders only after mount: the server cannot know the stored preference, so SSR shows the row unselected.
 */
const { t } = useI18n()
const colorMode = useColorMode()
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})
const options = [
  { value: 'light', icon: 'i-lucide-sun' },
  { value: 'system', icon: 'i-lucide-monitor' },
  { value: 'dark', icon: 'i-lucide-moon' }
] as const
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="t('landing.footer.theme')"
    class="inline-flex items-center gap-0.5 rounded-full p-0.5 ring-1 ring-(--landing-hairline)"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      role="radio"
      :aria-checked="mounted && colorMode.preference === option.value"
      :aria-label="t(`nav.theme_${option.value}`)"
      :title="t(`nav.theme_${option.value}`)"
      class="grid size-7 place-items-center rounded-full text-muted transition-colors hover:text-default"
      :class="mounted && colorMode.preference === option.value ? 'bg-(--landing-card) text-highlighted shadow-sm' : ''"
      @click="colorMode.preference = option.value"
    >
      <UIcon
        :name="option.icon"
        class="size-3.5"
      />
    </button>
  </div>
</template>
