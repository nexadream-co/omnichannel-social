<script setup lang="ts">
import { ONBOARDING_STEPS } from '#shared/utils/onboarding'
import type { CreatorProfile } from '~/composables/useCreatorAuth'

/**
 * The getting-started checklist. Finished steps fold into one row of small chips, the next step is a large card
 * with its own button, and the steps after it stay short rows: on a phone the first screen shows what to do now,
 * not a list of what is already done.
 */
const props = defineProps<{ onboarding: CreatorProfile['onboarding'], compact?: boolean }>()
const { t } = useI18n()
const localePath = useLocalePath()

const steps = computed(() => ONBOARDING_STEPS.map((step, index) => ({ ...step, number: index + 1, done: Boolean(props.onboarding[step.key]) })))
const done = computed(() => steps.value.filter(step => step.done))
const next = computed(() => steps.value.find(step => !step.done) ?? null)
const later = computed(() => steps.value.filter(step => !step.done && step.key !== next.value?.key))
</script>

<template>
  <div class="space-y-2">
    <ul
      v-if="done.length"
      class="flex flex-wrap gap-1.5"
      :aria-label="t('onboarding.doneLabel')"
    >
      <li
        v-for="step in done"
        :key="step.key"
        class="inline-flex items-center gap-1.5 rounded-full bg-success/10 py-1 pl-1.5 pr-2.5 text-xs font-medium text-success animate-card-in"
      >
        <UIcon
          name="i-lucide-circle-check"
          class="size-4"
        />
        {{ t(step.titleKey) }}
      </li>
    </ul>

    <NuxtLink
      v-if="next"
      :to="localePath(next.to)"
      class="group flex items-center gap-3 rounded-2xl bg-primary/10 text-left motion-safe:transition-colors hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary"
      :class="compact ? 'p-3' : 'p-4'"
    >
      <span
        class="grid shrink-0 place-items-center rounded-xl bg-primary text-inverted"
        :class="compact ? 'size-9' : 'size-11'"
      >
        <UIcon
          :name="next.icon"
          :class="compact ? 'size-5' : 'size-6'"
        />
      </span>
      <span class="min-w-0 flex-1">
        <span class="block text-xs font-medium text-primary">{{ t('onboarding.stepOf', { n: next.number, total: steps.length }) }}</span>
        <span class="block font-semibold text-highlighted">{{ t(next.titleKey) }}</span>
        <span
          v-if="!compact"
          class="block text-sm text-muted"
        >{{ t(next.bodyKey) }}</span>
      </span>
      <span
        class="hidden shrink-0 items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-sm font-medium text-inverted sm:inline-flex"
      >
        {{ t('onboarding.start') }}
        <UIcon
          name="i-lucide-arrow-right"
          class="size-4 motion-safe:transition-transform group-hover:translate-x-0.5"
        />
      </span>
      <UIcon
        name="i-lucide-chevron-right"
        class="size-5 shrink-0 text-primary sm:hidden"
      />
    </NuxtLink>

    <ul
      v-if="later.length"
      class="space-y-1.5"
    >
      <li
        v-for="step in later"
        :key="step.key"
      >
        <NuxtLink
          :to="localePath(step.to)"
          class="flex w-full items-center gap-3 rounded-xl bg-elevated/70 px-3 py-2 text-left motion-safe:transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
        >
          <span class="grid size-6 shrink-0 place-items-center rounded-full bg-default text-xs font-semibold text-muted">{{ step.number }}</span>
          <span class="min-w-0 flex-1 truncate text-sm text-default">{{ t(step.titleKey) }}</span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-4 shrink-0 text-muted"
          />
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
