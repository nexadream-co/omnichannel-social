<script setup lang="ts">
import type { LinkRow } from '~/pages/app/links/index.vue'

/**
 * "Bantu tulis caption": pick a product (or type its name), pick a tone, get three captions to start from.
 * "Pakai" puts one in the caption box; the previous caption comes back with "Urungkan".
 */
const open = defineModel<boolean>('open', { default: false })
const caption = defineModel<string>('caption', { required: true })
const props = defineProps<{ platform?: string | null }>()
const { t } = useI18n()
const toast = useToast()

const products = ref<LinkRow[]>([])
const productId = ref<string | undefined>()
const productName = ref('')
const tone = ref<'santai' | 'jujur' | 'promo'>('santai')
const notes = ref('')
const ideas = ref<string[]>([])
const busy = ref(false)

watch(open, async (value) => {
  if (!value || products.value.length) return
  products.value = (await apiFetch<{ items: LinkRow[] }>('/api/app/links', { query: { archived: 'false', limit: 100 } }).catch(() => ({ items: [] }))).items
  // Start from a product already in the caption, else the newest one.
  const inCaption = products.value.find(link => link.shortUrl && caption.value.includes(link.shortUrl))
  productId.value = (inCaption ?? products.value[0])?.id
})
const productItems = computed(() => products.value.map(link => ({ value: link.id, label: link.title || link.destinationUrl })))
const tones = computed(() => (['santai', 'jujur', 'promo'] as const).map(value => ({ value, label: t(`captionIdeas.tone.${value}`) })))
const canAsk = computed(() => Boolean(productId.value || productName.value.trim()))

async function ask() {
  if (!canAsk.value) return
  busy.value = true
  try {
    const result = await apiFetch<{ captions: string[] }>('/api/app/captions/ideas', {
      method: 'POST',
      body: { linkId: productId.value, product: productId.value ? undefined : productName.value, tone: tone.value, notes: notes.value || undefined, platform: props.platform ?? undefined }
    })
    ideas.value = result.captions
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    busy.value = false
  }
}

function use(text: string) {
  const previous = caption.value
  caption.value = text
  open.value = false
  toast.add({
    id: 'caption-idea',
    title: t('captionIdeas.used'),
    icon: 'i-lucide-sparkles',
    color: 'success',
    actions: previous.trim() ? [{ label: t('common.undo'), onClick: () => { caption.value = previous } }] : undefined
  })
}
</script>

<template>
  <ResponsiveSheet
    v-model:open="open"
    :title="t('captionIdeas.title')"
    :description="t('captionIdeas.description')"
  >
    <template #body>
      <form
        class="space-y-4"
        @submit.prevent="ask"
      >
        <UFormField :label="t('captionIdeas.product')">
          <USelect
            v-if="productItems.length"
            v-model="productId"
            :items="productItems"
            class="w-full"
          />
          <UInput
            v-else
            v-model="productName"
            :maxlength="200"
            :placeholder="t('captionIdeas.productPlaceholder')"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('captionIdeas.toneLabel')">
          <URadioGroup
            v-model="tone"
            :items="tones"
            orientation="horizontal"
            variant="card"
            :ui="{ fieldset: 'grid grid-cols-3 gap-2', item: 'w-full justify-center' }"
          />
        </UFormField>
        <UFormField
          :label="t('captionIdeas.notes')"
          :hint="t('common.optional')"
        >
          <UInput
            v-model="notes"
            :maxlength="300"
            :placeholder="t('captionIdeas.notesPlaceholder')"
            class="w-full"
          />
        </UFormField>
        <UButton
          type="submit"
          icon="i-lucide-sparkles"
          :label="ideas.length ? t('captionIdeas.again') : t('captionIdeas.ask')"
          :loading="busy"
          :disabled="!canAsk"
          block
          class="rounded-full"
        />
      </form>

      <div
        v-if="busy && !ideas.length"
        class="mt-5 space-y-3"
      >
        <USkeleton
          v-for="n in 3"
          :key="n"
          class="h-28 rounded-2xl"
        />
      </div>
      <TransitionGroup
        v-else-if="ideas.length"
        tag="ul"
        name="list"
        class="mt-5 space-y-3"
        :class="busy && 'opacity-60'"
      >
        <li
          v-for="(idea, index) in ideas"
          :key="idea"
          class="rounded-2xl bg-elevated/60 p-4"
        >
          <p class="whitespace-pre-line text-sm text-default">
            {{ idea }}
          </p>
          <UButton
            :label="t('captionIdeas.use')"
            icon="i-lucide-check"
            size="sm"
            :variant="index === 0 ? 'solid' : 'soft'"
            class="mt-3 rounded-full"
            @click="use(idea)"
          />
        </li>
      </TransitionGroup>
    </template>
  </ResponsiveSheet>
</template>
