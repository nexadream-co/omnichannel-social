<script setup lang="ts">
import { useIntersectionObserver } from '@vueuse/core'

// `compact`: a smaller heading for pages that lead with a big card of their own (the billing header).
// `quietOnPhone`: pages under the Postingan tabs, where the tabs already name the page: on a phone the description
// hides and the actions sit beside the title, so the content starts high on the screen.
const props = defineProps<{ title: string, description?: string, compact?: boolean, quietOnPhone?: boolean }>()

// The phone navbar shows the title once this heading scrolls out of view (CreatorShell reads shell:pageTitle).
const pageTitle = useState<{ title: string, visible: boolean }>('shell:pageTitle', () => ({ title: '', visible: true }))
const heading = ref<HTMLElement | null>(null)

useIntersectionObserver(heading, ([entry]) => {
  pageTitle.value = { title: props.title, visible: entry?.isIntersecting ?? true }
})
onBeforeUnmount(() => {
  pageTitle.value = { title: '', visible: true }
})
</script>

<template>
  <div
    class="flex items-start justify-between gap-3"
    :class="quietOnPhone ? 'mb-4 flex-nowrap items-center sm:mb-6 sm:flex-wrap sm:items-start' : 'mb-6 flex-wrap'"
  >
    <div class="min-w-0">
      <h1
        ref="heading"
        class="app-title text-highlighted"
        :class="compact ? 'text-2xl' : quietOnPhone ? 'text-2xl sm:text-4xl' : 'text-3xl sm:text-4xl'"
      >
        {{ title }}
      </h1>
      <p
        v-if="description"
        class="text-muted mt-2 max-w-2xl text-pretty"
        :class="quietOnPhone && 'hidden sm:block'"
      >
        {{ description }}
      </p>
    </div>
    <div
      v-if="$slots.default"
      class="flex flex-wrap gap-2 sm:w-auto"
      :class="quietOnPhone ? 'shrink-0' : 'w-full'"
    >
      <slot />
    </div>
  </div>
</template>
