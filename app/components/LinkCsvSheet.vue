<script setup lang="ts">
/**
 * Link Produk → "Impor dari CSV": pick a spreadsheet file, see how many rows it has, choose whether the products also
 * go on the Etalase, then import. The answer lists what was added, what was already in the vault and which rows were
 * skipped (with the row number and the reason). Plan feature csvImportExport; the page opens the upgrade dialog first
 * when the plan lacks it.
 */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ imported: [created: number] }>()

const { t } = useI18n()
const toast = useToast()
const entitlements = useEntitlements()

interface Result { created: number, duplicates: number, skipped: { row: number, reason: string }[] }
const file = ref<File | null>(null)
const text = ref('')
const rows = ref(0)
const showInBio = ref(false)
const busy = ref(false)
const result = ref<Result | null>(null)
const input = useTemplateRef<HTMLInputElement>('input')
const MAX_BYTES = 1_000_000

watch(open, (value) => {
  if (!value) return
  file.value = null
  text.value = ''
  rows.value = 0
  result.value = null
})

async function pick(event: Event) {
  const picked = (event.target as HTMLInputElement).files?.[0] ?? null
  ;(event.target as HTMLInputElement).value = ''
  if (!picked) return
  if (picked.size > MAX_BYTES) {
    toast.add({ title: t('links.csv.tooBig'), color: 'error' })
    return
  }
  file.value = picked
  text.value = await picked.text()
  // Rows with something in them, minus the header line.
  rows.value = Math.max(0, text.value.split(/\r?\n/).filter(line => line.trim()).length - 1)
  result.value = null
}

function downloadExample() {
  const example = '\uFEFFLink produk,Nama produk,Harga,Tag\r\nhttps://shopee.co.id/contoh-produk-1,Serum Niacinamide 10%,129000,skincare\r\nhttps://www.tokopedia.com/contoh/produk-2,Tumbler Stainless 900ml,65000,"rumah, dapur"\r\n'
  const url = URL.createObjectURL(new Blob([example], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'contoh-link-produk.csv'
  link.click()
  URL.revokeObjectURL(url)
}

async function submit() {
  if (!text.value) return
  busy.value = true
  try {
    result.value = await apiFetch<Result>('/api/app/links/import', { method: 'POST', body: { csv: text.value, showInBio: showInBio.value } })
    if (result.value.created) emit('imported', result.value.created)
  } catch (caught) {
    if (!entitlements.handlePlanError(caught)) toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ResponsiveSheet
    v-model:open="open"
    :title="t('links.csv.importTitle')"
    :description="t('links.csv.importHint')"
  >
    <template #body>
      <div
        v-if="result"
        class="space-y-3"
      >
        <UAlert
          :color="result.created ? 'success' : 'neutral'"
          variant="subtle"
          :icon="result.created ? 'i-lucide-circle-check' : 'i-lucide-info'"
          :title="t('links.csv.done', { created: result.created, duplicates: result.duplicates, skipped: result.skipped.length })"
          :description="result.created ? t('links.csv.doneFill') : undefined"
        />
        <div
          v-if="result.skipped.length"
          class="rounded-lg bg-elevated p-3"
        >
          <p class="text-sm font-medium text-highlighted">
            {{ t('links.csv.skippedTitle') }}
          </p>
          <ul class="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm">
            <li
              v-for="item in result.skipped"
              :key="item.row"
              class="text-muted"
            >
              <span class="font-medium text-default">{{ t('links.csv.row', { n: item.row }) }}</span> · {{ item.reason }}
            </li>
          </ul>
        </div>
      </div>
      <div
        v-else
        class="space-y-4"
      >
        <div class="rounded-lg bg-elevated p-3 text-sm text-muted">
          <p>{{ t('links.csv.columns') }}</p>
          <UButton
            icon="i-lucide-download"
            :label="t('links.csv.example')"
            color="neutral"
            variant="link"
            class="mt-1 px-0"
            @click="downloadExample"
          />
        </div>
        <input
          ref="input"
          type="file"
          accept=".csv,text/csv"
          class="hidden"
          @change="pick"
        >
        <button
          type="button"
          class="flex w-full items-center gap-3 rounded-lg bg-(--app-tint) p-4 text-left outline-none hover:bg-(--app-tint-strong) focus-visible:ring-2 focus-visible:ring-primary"
          @click="input?.click()"
        >
          <span class="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
            <UIcon
              :name="file ? 'i-lucide-file-check' : 'i-lucide-file-up'"
              class="size-5"
            />
          </span>
          <span class="min-w-0">
            <span class="block truncate font-medium text-highlighted">{{ file ? file.name : t('links.csv.pick') }}</span>
            <span class="block text-xs text-muted">{{ file ? t('links.csv.rows', { n: rows }) : t('links.csv.pickHint') }}</span>
          </span>
        </button>
        <USwitch
          v-model="showInBio"
          :label="t('links.csv.showInBio')"
          :description="t('links.csv.showInBioHint')"
        />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :label="result ? t('common.close') : t('common.cancel')"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          v-if="!result"
          icon="i-lucide-upload"
          :label="t('links.csv.import')"
          :loading="busy"
          :disabled="!text"
          @click="submit"
        />
      </div>
    </template>
  </ResponsiveSheet>
</template>
