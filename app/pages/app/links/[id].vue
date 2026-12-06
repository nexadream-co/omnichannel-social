<script setup lang="ts">
import { PLATFORM_META } from '#shared/channels/registry'
import type { Platform } from '#shared/channels/types'
import { extractProductUrl, MERCHANT_META } from '#shared/utils/links'
import type { LinkRow } from './index.vue'

interface Stats {
  window: { days: number, requestedDays: number, clamped: boolean, today: string }
  totals: { clicks: number, uniques: number }
  daily: { day: string, clicks: number }[]
  bySource: { source: string, channel: string | null, clicks: number }[]
  devices: { device: string, clicks: number }[]
  cities: { city: string, clicks: number }[]
}

definePageMeta({ layout: 'creator' })
const { t, locale } = useI18n()
const toast = useToast()
const route = useRoute()
const id = String(route.params.id)
useHead({ title: () => t('links.stats') })

const link = ref<LinkRow | null>(null)
const stats = ref<Stats | null>(null)
const days = ref<7 | 30 | 90>(7)
const form = reactive({ title: '', priceIdr: null as number | null })
const saving = ref(false)
const pop = useCheckPop()
const productPhoto = useProductPhoto()
const photoBusy = ref(false)
const dirty = computed(() => Boolean(link.value) && (form.title !== (link.value!.title ?? '') || (form.priceIdr ?? null) !== (link.value!.priceIdr ?? null)))
useUnsavedChanges(dirty)

async function loadStats() {
  stats.value = await apiFetch<Stats>(`/api/app/links/${id}/stats`, { query: { days: days.value } })
}
onMounted(async () => {
  link.value = await apiFetch<LinkRow>(`/api/app/links/${id}`)
  Object.assign(form, { title: link.value.title ?? '', priceIdr: link.value.priceIdr })
  await loadStats()
})
watch(days, loadStats)

async function save() {
  saving.value = true
  try {
    link.value = await apiFetch<LinkRow>(`/api/app/links/${id}`, { method: 'PATCH', body: { title: form.title || null, priceIdr: form.priceIdr || null } })
    pop.trigger()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    saving.value = false
  }
}

// "Link mati?": the shop said the product is gone. The short link stays the same, so every post and the Etalase
// keep working once the creator pastes the new shop address.
const replacement = ref('')
const replacing = ref(false)
async function replaceDestination() {
  const url = extractProductUrl(replacement.value)
  if (!url) return
  replacing.value = true
  try {
    link.value = await apiFetch<LinkRow>(`/api/app/links/${id}`, { method: 'PATCH', body: { destinationUrl: url } })
    replacement.value = ''
    toast.add({ title: t('links.replaced'), description: t('links.replacedHint'), icon: 'i-lucide-circle-check', color: 'success' })
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    replacing.value = false
  }
}

async function pickPhoto(file: File) {
  photoBusy.value = true
  try {
    link.value = await productPhoto.setLinkPhoto(id, file)
    toast.add({ title: t('links.photoSaved'), color: 'success' })
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    photoBusy.value = false
  }
}

function sourceLabel(row: { source: string, channel: string | null }) {
  const source = t(`analytics.source.${row.source}`)
  return row.channel && row.channel in PLATFORM_META ? `${source} · ${PLATFORM_META[row.channel as Platform].name}` : source
}
const ranges = computed(() => ([7, 30, 90] as const).map(value => ({ value, label: t(`analytics.range.${value}`) })))
</script>

<template>
  <div class="w-full max-w-3xl mx-auto space-y-5 pb-20 lg:pb-0">
    <CommandBar :title="t('links.stats')" />
    <UAlert
      v-if="link?.health === 'broken'"
      color="warning"
      variant="subtle"
      icon="i-lucide-link-2-off"
      :title="t('links.brokenTitle')"
    >
      <template #description>
        <p>{{ t('links.brokenHint') }}</p>
        <form
          class="mt-3 flex flex-col gap-2 sm:flex-row"
          @submit.prevent="replaceDestination"
        >
          <UInput
            v-model="replacement"
            type="url"
            inputmode="url"
            :placeholder="t('links.replacePlaceholder')"
            class="flex-1"
          />
          <UButton
            type="submit"
            icon="i-lucide-refresh-cw"
            :label="t('links.replace')"
            :loading="replacing"
            :disabled="!extractProductUrl(replacement)"
            class="justify-center"
          />
        </form>
      </template>
    </UAlert>
    <UCard v-if="link">
      <div class="flex gap-4">
        <ProductPhotoButton
          :src="link.imageUrl"
          :title="link.title"
          :merchant="link.merchant"
          :busy="photoBusy"
          class="size-20"
          @pick="pickPhoto"
        />
        <div class="min-w-0 flex-1 space-y-1">
          <span
            class="text-xs font-medium px-1.5 py-0.5 rounded text-white"
            :style="{ background: MERCHANT_META[link.merchant].color }"
          >{{ MERCHANT_META[link.merchant].label }}</span>
          <p class="font-medium text-highlighted line-clamp-2">
            {{ link.title || link.destinationUrl }}
          </p>
          <p class="text-sm text-primary truncate">
            {{ link.shortUrl }}
          </p>
        </div>
      </div>
      <div class="flex flex-wrap gap-2 mt-4">
        <CopyButton
          v-if="link.shortUrl"
          :text="link.shortUrl"
          :label="t('links.copy')"
          color="primary"
          variant="solid"
        />
        <UButton
          icon="i-lucide-qr-code"
          variant="outline"
          :label="t('links.qr')"
          @click="link.shortUrl && downloadQr(link.shortUrl, `qr-${link.slug}`)"
        />
      </div>
      <USeparator class="my-4" />
      <form
        class="grid sm:grid-cols-[1fr_12rem] gap-3"
        @submit.prevent="save"
      >
        <UFormField :label="t('links.productTitle')">
          <UInput
            v-model="form.title"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('links.price')">
          <LinkPriceInput v-model="form.priceIdr" />
        </UFormField>
        <button
          type="submit"
          class="sr-only"
          tabindex="-1"
        >
          {{ t('common.save') }}
        </button>
      </form>
    </UCard>

    <UCard v-if="stats">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div class="flex gap-6">
          <div>
            <p class="text-2xl font-semibold text-highlighted">
              {{ formatCompact(stats.totals.clicks, locale) }}
            </p>
            <p class="text-xs text-muted">
              {{ t('analytics.clicks') }}
            </p>
          </div>
          <div>
            <p class="text-2xl font-semibold text-highlighted">
              {{ formatCompact(stats.totals.uniques, locale) }}
            </p>
            <p class="text-xs text-muted">
              {{ t('analytics.uniques') }}
            </p>
          </div>
        </div>
        <USelect
          v-model="days"
          :items="ranges"
          class="w-32"
        />
      </div>
      <UAlert
        v-if="stats.window.clamped"
        color="info"
        variant="subtle"
        class="mb-4"
        :title="t('analytics.clamped', { days: stats.window.days })"
      />
      <ClickBars
        :daily="stats.daily"
        :days="stats.window.days"
        :today="stats.window.today"
      />
      <div class="grid sm:grid-cols-3 gap-4 mt-6 text-sm">
        <div>
          <p class="font-medium mb-2">
            {{ t('analytics.bySource') }}
          </p>
          <p
            v-for="row in stats.bySource"
            :key="`${row.source}${row.channel}`"
            class="flex justify-between gap-2 py-0.5"
          >
            <span class="text-muted truncate">{{ sourceLabel(row) }}</span><span>{{ row.clicks }}</span>
          </p>
        </div>
        <div>
          <p class="font-medium mb-2">
            {{ t('analytics.devices') }}
          </p>
          <p
            v-for="row in stats.devices"
            :key="row.device"
            class="flex justify-between gap-2 py-0.5"
          >
            <span class="text-muted">{{ t(`analytics.device.${row.device}`, row.device) }}</span><span>{{ row.clicks }}</span>
          </p>
        </div>
        <div>
          <p class="font-medium mb-2">
            {{ t('analytics.cities') }}
          </p>
          <p
            v-for="row in stats.cities"
            :key="row.city"
            class="flex justify-between gap-2 py-0.5"
          >
            <span class="text-muted truncate">{{ row.city }}</span><span>{{ row.clicks }}</span>
          </p>
        </div>
      </div>
    </UCard>

    <StickyActionBar v-if="link && (dirty || pop.done.value)">
      <template #leading>
        {{ dirty ? t('links.unsavedHint') : '' }}
      </template>
      <SaveButton
        :loading="saving"
        :done="pop.done.value"
        :busy-label="t('busy.saving')"
        @click="save"
      />
    </StickyActionBar>
  </div>
</template>
