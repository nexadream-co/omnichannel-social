<script setup lang="ts">
import { autoPublishEta, blogSeoChecks } from '#shared/utils/blog'

interface Post {
  id: string
  slug: string
  title: string
  excerpt: string | null
  content: string
  coverImageUrl: string | null
  coverImageAlt: string | null
  categoryId: string | null
  status: 'draft' | 'published'
  publishedAt: string | null
  autoPublish: boolean
  authorName: string | null
  metaTitle: string | null
  metaDescription: string | null
  focusKeyword: string | null
  canonicalUrl: string | null
  ogImageUrl: string | null
  noindex: boolean
  readingMinutes: number
  tags: { id: string, name: string }[]
  queuePosition: number | null
  url: string
}
interface Category { id: string, name: string }

definePageMeta({ layout: 'admin' })
const route = useRoute()
const toast = useToast()
const auth = useStaffAuth()
const { confirm } = useConfirmDialog()
const isNew = computed(() => route.params.id === 'new')
const canWrite = computed(() => auth.hasPermission('blog.write'))
const siteUrl = useRuntimeConfig().public.siteUrl.replace(/\/+$/, '')

const blank = () => ({
  title: '', slug: '', content: '<p></p>', excerpt: '', coverImageUrl: '', coverImageAlt: '', categoryId: '' as string,
  tags: [] as string[], autoPublish: true, publishedAt: '', authorName: '',
  metaTitle: '', metaDescription: '', focusKeyword: '', canonicalUrl: '', ogImageUrl: '', noindex: false
})
const form = reactive(blank())
const post = ref<Post | null>(null)
const loaded = ref(false)
const saved = ref(JSON.stringify(form))
const dirty = computed(() => loaded.value && JSON.stringify(form) !== saved.value)
const slugTouched = ref(false)
useHead({ title: () => form.title || 'Artikel baru' })

const categories = ref<Category[]>([])
const tagOptions = ref<string[]>([])

function fill(p: Post) {
  post.value = p
  Object.assign(form, {
    title: p.title, slug: p.slug, content: p.content || '<p></p>', excerpt: p.excerpt ?? '',
    coverImageUrl: p.coverImageUrl ?? '', coverImageAlt: p.coverImageAlt ?? '', categoryId: p.categoryId ?? '',
    tags: p.tags.map(t => t.name), autoPublish: p.autoPublish, publishedAt: p.publishedAt ? toLocalInput(p.publishedAt) : '',
    authorName: p.authorName ?? '', metaTitle: p.metaTitle ?? '', metaDescription: p.metaDescription ?? '',
    focusKeyword: p.focusKeyword ?? '', canonicalUrl: p.canonicalUrl ?? '', ogImageUrl: p.ogImageUrl ?? '', noindex: p.noindex
  })
  slugTouched.value = true
  // The editor normalises the HTML on load; compare against what it settles on, not the raw server string.
  nextTick(() => {
    saved.value = JSON.stringify(form)
  })
}

async function load() {
  loaded.value = false
  const [cats, tags] = await Promise.all([
    apiFetch<{ items: Category[] }>('/api/admin/blog/categories'),
    apiFetch<{ items: { name: string }[] }>('/api/admin/blog/tags', { query: { limit: 200 } })
  ])
  categories.value = cats.items
  tagOptions.value = tags.items.map(t => t.name)
  if (isNew.value) {
    Object.assign(form, blank(), { authorName: auth.profile.value?.user.name ?? '' })
    post.value = null
    slugTouched.value = false
  } else {
    fill(await apiFetch<Post>(`/api/admin/blog/posts/${route.params.id}`))
  }
  loaded.value = true
  await nextTick()
  saved.value = JSON.stringify(form)
}
onMounted(load)
watch(() => route.params.id, (id, old) => {
  if (id !== old && old !== 'new') load()
})

const slugify = (v: string) => v.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '')
watch(() => form.title, (title) => {
  if (!slugTouched.value) form.slug = slugify(title)
})

function toLocalInput(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const categoryItems = computed(() => [{ label: 'Tanpa kategori', value: '' }, ...categories.value.map(c => ({ label: c.name, value: c.id }))])
async function addCategory(name: string) {
  try {
    const created = await apiFetch<Category>('/api/admin/blog/categories', { method: 'POST', body: { name } })
    categories.value.push(created)
    form.categoryId = created.id
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Kategori gagal dibuat.'), color: 'error' })
  }
}
function addTag(name: string) {
  const clean = name.trim()
  if (!clean) return
  if (!tagOptions.value.includes(clean)) tagOptions.value.push(clean)
  if (!form.tags.includes(clean)) form.tags.push(clean)
}

const coverOpen = ref(false)
const wordCount = computed(() => {
  const text = form.content.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').trim()
  return text ? text.split(/\s+/).length : 0
})
const seoChecks = computed(() => blogSeoChecks({ ...form, contentHtml: form.content }))
const seoScore = computed(() => seoChecks.value.filter(c => c.ok).length)
const seoColor = computed(() => {
  const ratio = seoScore.value / seoChecks.value.length
  return ratio >= 0.8 ? 'success' : ratio >= 0.5 ? 'warning' : 'error'
})
const preview = computed(() => ({
  title: (form.metaTitle || form.title || 'Judul artikel').slice(0, 70),
  url: `${siteUrl.replace(/^https?:\/\//, '')} › blog › ${form.slug || 'alamat-artikel'}`,
  description: form.metaDescription || form.excerpt || form.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Deskripsi yang tampil di hasil pencarian Google.'
}))

const isScheduled = computed(() => post.value?.status === 'published' && post.value.publishedAt && new Date(post.value.publishedAt) > new Date())
const statusLabel = computed(() => {
  if (!post.value) return { label: 'Belum disimpan', color: 'neutral' as const }
  if (post.value.status === 'draft') return { label: 'Draf', color: 'neutral' as const }
  return isScheduled.value ? { label: 'Terjadwal', color: 'info' as const } : { label: 'Terbit', color: 'success' as const }
})

const saving = ref<'draft' | 'published' | null>(null)
async function save(status: 'draft' | 'published'): Promise<boolean> {
  if (!form.title.trim()) {
    toast.add({ title: 'Isi judul artikel dulu.', color: 'warning' })
    return false
  }
  saving.value = status
  const body = {
    title: form.title, slug: form.slug || undefined, content: form.content, excerpt: form.excerpt || null,
    coverImageUrl: form.coverImageUrl || null, coverImageAlt: form.coverImageAlt || null, categoryId: form.categoryId || null,
    tags: form.tags, status, autoPublish: form.autoPublish,
    publishedAt: form.publishedAt ? new Date(form.publishedAt).toISOString() : (isNew.value ? undefined : null),
    authorName: form.authorName || null, metaTitle: form.metaTitle || null, metaDescription: form.metaDescription || null,
    focusKeyword: form.focusKeyword || null, canonicalUrl: form.canonicalUrl || null, ogImageUrl: form.ogImageUrl || null, noindex: form.noindex
  }
  try {
    const result = isNew.value
      ? await apiFetch<Post>('/api/admin/blog/posts', { method: 'POST', body })
      : await apiFetch<Post>(`/api/admin/blog/posts/${post.value!.id}`, { method: 'PATCH', body })
    const wasNew = isNew.value
    fill(result)
    toast.add({ title: status === 'published' ? (wasNew || post.value?.status !== 'published' ? 'Artikel terbit.' : 'Artikel diperbarui.') : 'Draf disimpan.', color: 'success' })
    if (wasNew) {
      allowNextLeave()
      await navigateTo(`/admin/blog/${result.id}`, { replace: true })
    }
    return true
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Artikel gagal disimpan.'), color: 'error' })
    return false
  } finally {
    saving.value = null
  }
}
const { allowNextLeave } = useUnsavedChanges(dirty, { saveDraft: () => save(post.value?.status ?? 'draft') })

async function remove() {
  if (!post.value || !await confirm({ title: `Hapus “${form.title}”?`, description: 'Artikel dihapus permanen dan alamatnya tidak bisa dibuka lagi.', color: 'error', confirmLabel: 'Hapus' })) return
  try {
    await apiFetch(`/api/admin/blog/posts/${post.value.id}`, { method: 'DELETE' })
    allowNextLeave()
    toast.add({ title: 'Artikel dihapus.', color: 'success' })
    await navigateTo('/admin/blog')
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Artikel gagal dihapus.'), color: 'error' })
  }
}
</script>

<template>
  <div class="max-w-6xl space-y-4">
    <CommandBar
      :title="isNew ? 'Artikel baru' : (form.title || 'Tanpa judul')"
      :description="isNew ? undefined : `/blog/${form.slug}`"
    >
      <UButton
        to="/admin/blog"
        color="neutral"
        variant="ghost"
        icon="i-lucide-arrow-left"
        label="Semua artikel"
        class="hidden sm:inline-flex"
      />
      <UButton
        v-if="post?.status === 'published' && !isScheduled"
        :to="post.url"
        target="_blank"
        color="neutral"
        variant="outline"
        icon="i-lucide-external-link"
        label="Lihat"
      />
      <template v-if="canWrite">
        <UButton
          v-if="post?.status !== 'published'"
          color="neutral"
          variant="outline"
          icon="i-lucide-save"
          label="Simpan draf"
          :loading="saving === 'draft'"
          :disabled="!!saving"
          @click="save('draft')"
        />
        <UButton
          icon="i-lucide-send"
          :label="post?.status === 'published' ? 'Perbarui' : 'Terbitkan'"
          :loading="saving === 'published'"
          :disabled="!!saving"
          @click="save('published')"
        />
      </template>
    </CommandBar>

    <div
      v-if="!loaded"
      class="grid gap-4 lg:grid-cols-[1fr_20rem]"
    >
      <USkeleton class="h-[32rem] w-full" />
      <USkeleton class="h-96 w-full" />
    </div>
    <div
      v-else
      class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] items-start"
    >
      <div class="space-y-3 min-w-0">
        <textarea
          v-model="form.title"
          rows="1"
          maxlength="200"
          :disabled="!canWrite"
          placeholder="Judul artikel"
          aria-label="Judul artikel"
          class="blog-title w-full resize-none bg-transparent px-1 text-2xl sm:text-3xl font-bold leading-tight text-highlighted placeholder:text-dimmed outline-none"
        />
        <BlogBlockEditor
          v-model="form.content"
          :editable="canWrite"
        />
        <p class="text-xs text-muted px-1">
          {{ wordCount }} kata · ±{{ Math.max(1, Math.round(wordCount / 200)) }} menit baca. Arahkan kursor ke blok untuk menambah, menyeret atau mengubahnya; ketik <kbd class="px-1 rounded bg-elevated">/</kbd> untuk memilih blok.
        </p>
      </div>

      <aside class="space-y-4 lg:sticky lg:top-4">
        <UCard :ui="{ body: 'space-y-3' }">
          <div class="flex items-center justify-between">
            <p class="font-medium text-highlighted">
              Status
            </p>
            <UBadge
              :color="statusLabel.color"
              variant="subtle"
              :label="statusLabel.label"
            />
          </div>
          <p
            v-if="post?.status === 'published' && post.publishedAt"
            class="text-sm text-muted"
          >
            {{ isScheduled ? 'Tampil mulai' : 'Terbit' }} {{ formatDateTime(post.publishedAt) }}
          </p>
          <template v-if="post?.status !== 'published'">
            <USwitch
              v-model="form.autoPublish"
              :disabled="!canWrite"
              label="Ikut terbit otomatis"
              description="Setiap hari jam 08.00 WIB satu draf terlama di antrean terbit sendiri."
            />
            <p
              v-if="form.autoPublish && post?.queuePosition"
              class="text-sm text-info"
            >
              Antrean ke-{{ post.queuePosition }}, terbit sekitar {{ formatDateTime(autoPublishEta(post.queuePosition)) }}.
            </p>
          </template>
          <div
            v-if="post && canWrite"
            class="flex flex-col items-start gap-1 border-t border-default pt-2"
          >
            <UButton
              v-if="post.status === 'published'"
              color="neutral"
              variant="link"
              class="px-0"
              icon="i-lucide-undo-2"
              label="Kembalikan ke draf"
              :loading="saving === 'draft'"
              @click="save('draft')"
            />
            <UButton
              color="error"
              variant="link"
              class="px-0"
              icon="i-lucide-trash-2"
              label="Hapus artikel"
              @click="remove"
            />
          </div>
        </UCard>

        <UCard :ui="{ body: 'space-y-3' }">
          <p class="font-medium text-highlighted">
            Gambar unggulan
          </p>
          <div v-if="form.coverImageUrl">
            <img
              :src="form.coverImageUrl"
              :alt="form.coverImageAlt"
              class="w-full aspect-[1200/630] object-cover rounded-md bg-elevated"
            >
            <div
              v-if="canWrite"
              class="flex gap-2 mt-2"
            >
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                label="Ganti"
                @click="coverOpen = true"
              />
              <UButton
                size="sm"
                color="neutral"
                variant="ghost"
                label="Hapus"
                @click="form.coverImageUrl = ''; form.coverImageAlt = ''"
              />
            </div>
          </div>
          <UButton
            v-else-if="canWrite"
            block
            color="neutral"
            variant="outline"
            icon="i-lucide-image-plus"
            label="Pilih gambar"
            @click="coverOpen = true"
          />
          <UFormField
            v-if="form.coverImageUrl"
            label="Teks alternatif"
          >
            <UInput
              v-model="form.coverImageAlt"
              :maxlength="200"
              class="w-full"
            />
          </UFormField>
          <p class="text-xs text-muted">
            Tampil di daftar artikel dan saat link dibagikan. Ukuran terbaik 1200 × 630.
          </p>
        </UCard>

        <UCard :ui="{ body: 'space-y-3' }">
          <UFormField label="Kategori">
            <USelectMenu
              v-model="form.categoryId"
              :items="categoryItems"
              value-key="value"
              :disabled="!canWrite"
              create-item
              :search-input="{ placeholder: 'Cari atau buat kategori' }"
              class="w-full"
              @create="addCategory"
            />
          </UFormField>
          <UFormField
            label="Tag"
            hint="Enter untuk menambah"
          >
            <UInputMenu
              v-model="form.tags"
              :items="tagOptions"
              multiple
              create-item
              :disabled="!canWrite"
              placeholder="Contoh: tips shopee"
              class="w-full"
              @create="addTag"
            />
          </UFormField>
          <UFormField
            label="Ringkasan"
            :hint="`${form.excerpt.length}/300`"
            description="Tampil di kartu artikel. Kosongkan untuk memakai awal isi."
          >
            <UTextarea
              v-model="form.excerpt"
              :rows="3"
              :maxlength="300"
              :disabled="!canWrite"
              class="w-full"
            />
          </UFormField>
        </UCard>

        <UCard :ui="{ body: 'space-y-3' }">
          <div class="flex items-center justify-between">
            <p class="font-medium text-highlighted">
              SEO
            </p>
            <UBadge
              :color="seoColor"
              variant="subtle"
              :label="`${seoScore}/${seoChecks.length} beres`"
            />
          </div>
          <div class="rounded-md border border-default p-3 text-sm space-y-0.5">
            <p class="text-xs text-muted truncate">
              {{ preview.url }}
            </p>
            <p class="text-[#1a0dab] dark:text-[#8ab4f8] font-medium leading-snug line-clamp-2">
              {{ preview.title }}
            </p>
            <p class="text-xs text-muted line-clamp-2">
              {{ preview.description }}
            </p>
          </div>
          <UFormField
            label="Kata kunci utama"
            description="Kata yang dicari orang untuk menemukan artikel ini."
          >
            <UInput
              v-model="form.focusKeyword"
              :maxlength="60"
              :disabled="!canWrite"
              placeholder="Contoh: cara jualan affiliate"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Judul SEO"
            :hint="`${(form.metaTitle || form.title).length}/60`"
          >
            <UInput
              v-model="form.metaTitle"
              :maxlength="70"
              :placeholder="form.title || 'Sama dengan judul'"
              :disabled="!canWrite"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Deskripsi SEO"
            :hint="`${form.metaDescription.length}/160`"
          >
            <UTextarea
              v-model="form.metaDescription"
              :rows="3"
              :maxlength="170"
              :disabled="!canWrite"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Alamat artikel"
            :description="`/blog/${form.slug || '…'}`"
          >
            <UInput
              v-model="form.slug"
              :disabled="!canWrite"
              class="w-full"
              @update:model-value="slugTouched = true"
            />
          </UFormField>
          <ul class="space-y-1.5 text-sm">
            <li
              v-for="check in seoChecks"
              :key="check.key"
              class="flex gap-2"
            >
              <UIcon
                :name="check.ok ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
                class="size-4 mt-0.5 shrink-0"
                :class="check.ok ? 'text-success' : 'text-warning'"
              />
              <span :class="check.ok ? 'text-muted' : 'text-default'">{{ check.label }}</span>
            </li>
          </ul>
          <UCollapsible>
            <UButton
              color="neutral"
              variant="ghost"
              block
              class="justify-between px-0"
              label="Opsi lanjutan"
              trailing-icon="i-lucide-chevron-down"
            />
            <template #content>
              <div class="space-y-3 pt-3">
                <UFormField
                  label="Tanggal terbit"
                  description="Isi tanggal mendatang agar artikel yang diterbitkan baru tampil saat itu."
                >
                  <UInput
                    v-model="form.publishedAt"
                    type="datetime-local"
                    :disabled="!canWrite"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Nama penulis">
                  <UInput
                    v-model="form.authorName"
                    :maxlength="100"
                    :disabled="!canWrite"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  label="Link kanonis"
                  description="Hanya jika artikel ini salinan dari halaman lain."
                >
                  <UInput
                    v-model="form.canonicalUrl"
                    type="url"
                    placeholder="https://…"
                    :disabled="!canWrite"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  label="Gambar untuk dibagikan"
                  description="Kosongkan untuk memakai gambar unggulan."
                >
                  <UInput
                    v-model="form.ogImageUrl"
                    type="url"
                    placeholder="https://…"
                    :disabled="!canWrite"
                    class="w-full"
                  />
                </UFormField>
                <USwitch
                  v-model="form.noindex"
                  :disabled="!canWrite"
                  label="Sembunyikan dari Google"
                  description="Artikel tetap bisa dibuka lewat link, tapi tidak masuk hasil pencarian dan sitemap."
                />
              </div>
            </template>
          </UCollapsible>
        </UCard>
      </aside>
    </div>
    <BlogImageDialog
      v-model:open="coverOpen"
      title="Gambar unggulan"
      :initial-alt="form.coverImageAlt || form.title"
      @pick="(image) => { form.coverImageUrl = image.url; form.coverImageAlt = image.alt }"
    />
  </div>
</template>

<style scoped>
/* The title grows with its text, like the editor's first block. */
.blog-title {
  field-sizing: content;
}
</style>
