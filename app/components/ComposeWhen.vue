<script setup lang="ts">
import { clockLabel, matchingChip } from '~/utils/compose-when'
import type { BestTime } from '#shared/utils/best-time'
import { nextOccurrence, quickPostSlots } from '~/utils/schedule'

/** "Kapan diposting?": one-tap time chips, with the date and time inputs behind "Pilih sendiri…". */
const slot = defineModel<{ date: string, time: string }>({ required: true })
const props = defineProps<{ tz: string }>()
const { t, locale } = useI18n()

const chips = computed(() => quickPostSlots(props.tz))
const picked = computed(() => matchingChip(chips.value, slot.value))
// A time that is not one of the chips (from the calendar, or an edited post) opens the inputs straight away.
const custom = ref(!matchingChip(quickPostSlots(props.tz), slot.value))
// bestPicked is declared below; computed values are read only at render, after setup has run.
const showInputs = computed(() => custom.value || (!picked.value && !bestPicked.value))

// "Jam terbaikmu": learned from the creator's own posts (shown once there are enough of them).
const bestTime = useState<BestTime | null | undefined>('best-time', () => undefined)
onMounted(async () => {
  if (bestTime.value !== undefined) return
  bestTime.value = (await apiFetch<{ bestTime: BestTime | null }>('/api/app/planner/best-time').catch(() => ({ bestTime: null }))).bestTime
})
const bestSlot = computed(() => bestTime.value ? nextOccurrence(bestTime.value.time, props.tz) : null)
const bestPicked = computed(() => Boolean(bestSlot.value && slot.value.date === bestSlot.value.date && slot.value.time === bestSlot.value.time))
const bestPercent = computed(() => bestTime.value ? Math.round((bestTime.value.lift - 1) * 100) : 0)

function choose(chip: { date: string, time: string }) {
  custom.value = false
  slot.value = { date: chip.date, time: chip.time }
}
</script>

<template>
  <div class="space-y-3">
    <button
      v-if="bestTime && bestSlot"
      type="button"
      class="flex w-full items-center gap-3 rounded-2xl p-3 text-left motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-primary"
      :class="bestPicked ? 'bg-primary text-inverted' : 'bg-primary/10 hover:bg-primary/15'"
      :aria-pressed="bestPicked"
      @click="choose(bestSlot)"
    >
      <UIcon
        name="i-lucide-sparkles"
        class="size-5 shrink-0"
        :class="bestPicked ? '' : 'text-primary'"
      />
      <span class="min-w-0 flex-1">
        <span
          class="block text-sm font-semibold"
          :class="bestPicked ? '' : 'text-highlighted'"
        >{{ t('when.best', { time: clockLabel(bestSlot.time, locale) }) }}</span>
        <span
          class="block text-xs"
          :class="bestPicked ? 'opacity-90' : 'text-muted'"
        >{{ t('when.bestWhy', { percent: bestPercent, n: bestTime.sample }) }}</span>
      </span>
    </button>
    <div
      class="flex flex-wrap gap-2"
      role="radiogroup"
      :aria-label="t('composer.when')"
    >
      <UButton
        v-for="chip in chips"
        :key="chip.key"
        size="sm"
        role="radio"
        :aria-checked="!showInputs && picked?.key === chip.key"
        :color="!showInputs && picked?.key === chip.key ? 'primary' : 'neutral'"
        :variant="!showInputs && picked?.key === chip.key ? 'solid' : 'outline'"
        :label="t(`when.${chip.key}`, { time: clockLabel(chip.time, locale) })"
        @click="choose(chip)"
      />
      <UButton
        size="sm"
        role="radio"
        :aria-checked="showInputs"
        :color="showInputs ? 'primary' : 'neutral'"
        :variant="showInputs ? 'solid' : 'outline'"
        icon="i-lucide-calendar-days"
        :label="t('when.custom')"
        @click="custom = true"
      />
    </div>
    <div
      v-if="showInputs"
      class="grid grid-cols-2 gap-2"
    >
      <UFormField :label="t('composer.date')">
        <UInput
          v-model="slot.date"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t('composer.time')">
        <UInput
          v-model="slot.time"
          type="time"
          class="w-full"
        />
      </UFormField>
    </div>
    <p class="text-xs text-muted">
      {{ t(`timezones.${tz}`).split(' ')[0] }}
    </p>
  </div>
</template>
