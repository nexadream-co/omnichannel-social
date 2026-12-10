<script setup lang="ts">
import { SMALL_IMAGE_MAX_BYTES } from '#shared/utils/uploads'

/** Pick an image for an article: upload from the device, or paste a link (copied to our storage by default). */
const props = defineProps<{ title?: string, initialAlt?: string }>()
const emit = defineEmits<{ pick: [image: { url: string, alt: string }] }>()
const open = defineModel<boolean>('open', { default: false })
const toast = useToast()

const tab = ref<'upload' | 'url'>('upload')
const url = ref('')
const alt = ref('')
const keepCopy = ref(true)
const busy = ref(false)
const preview = ref<string | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

watch(open, (isOpen) => {
  if (!isOpen) return
  url.value = ''
  alt.value = props.initialAlt ?? ''
  preview.value = null
  busy.value = false
})

/** Large photos are scaled down in the browser first (server limit 4 MB); small PNG / WebP / GIF go up untouched. */
async function prepare(file: File): Promise<Blob> {
  if (file.size <= SMALL_IMAGE_MAX_BYTES * 0.9 && file.type !== 'image/heic') return file
  return resizeImage(file, 2000, Math.floor(SMALL_IMAGE_MAX_BYTES * 0.9))
}

async function onFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (fileInput.value) fileInput.value.value = ''
  if (!file) return
  busy.value = true
  try {
    const form = new FormData()
    form.append('file', await prepare(file), file.name)
    const result = await apiFetch<{ url: string }>('/api/admin/uploads', { method: 'POST', body: form })
    preview.value = result.url
    if (!alt.value) alt.value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Gambar gagal diunggah. Coba gambar lain.'), color: 'error' })
  } finally {
    busy.value = false
  }
}

async function confirm() {
  if (tab.value === 'url') {
    const link = url.value.trim()
    if (!/^https?:\/\//i.test(link)) {
      toast.add({ title: 'Tempel alamat gambar yang diawali https://.', color: 'warning' })
      return
    }
    if (keepCopy.value) {
      busy.value = true
      try {
        preview.value = (await apiFetch<{ url: string }>('/api/admin/uploads/from-url', { method: 'POST', body: { url: link } })).url
      } catch (caught) {
        toast.add({ title: extractErrorMessage(caught, 'Gambar di alamat itu tidak bisa diambil.'), color: 'error' })
        return
      } finally {
        busy.value = false
      }
    } else {
      preview.value = link
    }
  }
  if (!preview.value) return
  emit('pick', { url: preview.value, alt: alt.value.trim() })
  open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title || 'Tambah gambar'"
  >
    <template #body>
      <div class="space-y-4">
        <UTabs
          v-model="tab"
          :items="[{ value: 'upload', label: 'Unggah', icon: 'i-lucide-upload' }, { value: 'url', label: 'Dari link', icon: 'i-lucide-link' }]"
          :content="false"
          class="w-full"
        />
        <div v-if="tab === 'upload'">
          <input
            ref="fileInput"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            class="hidden"
            @change="onFile"
          >
          <button
            type="button"
            class="w-full rounded-lg border-2 border-dashed border-default hover:border-primary/60 transition-colors p-4 grid place-items-center gap-2 text-sm text-muted min-h-40"
            :disabled="busy"
            @click="fileInput?.click()"
          >
            <img
              v-if="preview"
              :src="preview"
              alt=""
              class="max-h-48 rounded-md object-contain"
            >
            <template v-else>
              <UIcon
                :name="busy ? 'i-lucide-loader-circle' : 'i-lucide-image-plus'"
                class="size-8"
                :class="busy && 'animate-spin'"
              />
              <span>{{ busy ? 'Mengunggah…' : 'Pilih gambar (JPG, PNG, WebP atau GIF)' }}</span>
            </template>
          </button>
          <p
            v-if="preview"
            class="mt-2 text-xs text-muted"
          >
            Klik gambar untuk menggantinya.
          </p>
        </div>
        <div
          v-else
          class="space-y-3"
        >
          <UFormField label="Link gambar">
            <UInput
              v-model="url"
              type="url"
              placeholder="https://…/gambar.jpg"
              class="w-full"
            />
          </UFormField>
          <UCheckbox
            v-model="keepCopy"
            label="Simpan salinan di server kita"
            description="Gambar tetap tampil walau situs aslinya menghapus atau memindahkannya."
          />
        </div>
        <UFormField
          label="Teks alternatif"
          hint="Untuk SEO dan pembaca layar"
          description="Jelaskan isi gambar dalam satu kalimat pendek."
        >
          <UInput
            v-model="alt"
            :maxlength="200"
            placeholder="Contoh: Kreator memotret produk skincare di meja"
            class="w-full"
          />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          color="neutral"
          variant="ghost"
          label="Batal"
          @click="open = false"
        />
        <UButton
          label="Pakai gambar"
          :loading="busy"
          :disabled="tab === 'upload' ? !preview : !url.trim()"
          @click="confirm"
        />
      </div>
    </template>
  </UModal>
</template>
