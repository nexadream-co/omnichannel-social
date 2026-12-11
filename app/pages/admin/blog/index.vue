<script setup lang="ts">
import { autoPublishEta } from '#shared/utils/blog'

interface Row {
  id: string
  slug: string
  title: string
  status: 'draft' | 'published'
  publishedAt: string | null
  autoPublish: boolean
  coverImageUrl: string | null
  authorName: string | null
  apiKeyId: string | null
  hasContent: boolean
  updatedAt: string
  categoryName: string | null
  tags: { id: string, name: string }[]
  queuePosition: number | null
}

definePageMeta({ layout: 'admin' })
useHead({ title: 'Blog' })
const auth = useStaffAuth()
const canWrite = computed(() => auth.hasPermission('blog.write'))
const status = ref<'all' | 'draft' | 'published'>('all')
const filters = computed(() => ({ status: status.value }))
const list = useServerList<Row>('/api/admin/blog/posts', { filters, limit: 20 })
onMounted(list.refresh)
const counts = computed(() => (list.extra.value.counts as { draft: number, published: number } | undefined) ?? { draft: 0, published: 0 })
const next = computed(() => list.extra.value.nextAutoPublish as { id: string, title: string } | null | undefined)
const tabs = computed(() => [
  { value: 'all', label: 'Semua' },
  { value: 'draft', label: `Draf (${counts.value.draft})` },
  { value: 'published', label: `Terbit (${counts.value.published})` }
])

function badge(row: Row) {
  if (row.status === 'draft') return { label: 'Draf', color: 'neutral' as const }
  if (row.publishedAt && new Date(row.publishedAt) > new Date()) return { label: 'Terjadwal', color: 'info' as const }
  return { label: 'Terbit', color: 'success' as const }
}
function subline(row: Row) {
  const parts = [row.categoryName || 'Tanpa kategori']
  if (row.status === 'published' && row.publishedAt) parts.push(formatDate(row.publishedAt))
  else if (row.queuePosition) parts.push(`terbit otomatis ±${formatDate(autoPublishEta(row.queuePosition))}`)
  else if (row.status === 'draft' && !row.autoPublish) parts.push('ditahan')
  else if (row.status === 'draft' && !row.hasContent) parts.push('isi masih kosong')
  if (row.apiKeyId) parts.push('via API')
  return parts.join(' · ')
}
</script>

<template>
  <div class="max-w-5xl">
    <CommandBar
      title="Blog"
      description="Artikel untuk situs publik. Setiap hari jam 08.00 WIB, satu draf terlama yang ikut antrean terbit otomatis."
    >
      <UButton
        to="/admin/blog/categories"
        color="neutral"
        variant="ghost"
        icon="i-lucide-folder"
        label="Kategori"
        class="hidden sm:inline-flex"
      />
      <UButton
        v-if="canWrite"
        to="/admin/blog/new"
        icon="i-lucide-plus"
        label="Artikel baru"
      />
    </CommandBar>
    <UAlert
      v-if="next"
      color="info"
      variant="subtle"
      icon="i-lucide-calendar-clock"
      class="mb-4"
      :title="`Terbit otomatis berikutnya: ${next.title}`"
      :description="`Sekitar ${formatDateTime(autoPublishEta(1))}. Matikan “Ikut terbit otomatis” di artikel untuk menahannya.`"
    />
    <div class="flex flex-wrap items-center gap-3 mb-4">
      <UTabs
        v-model="status"
        :items="tabs"
        :content="false"
        size="sm"
      />
      <UInput
        v-model="list.search.value"
        icon="i-lucide-search"
        placeholder="Cari judul atau alamat"
        class="flex-1 min-w-56"
      />
    </div>
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <div
        v-if="list.status.value === 'loading' && !list.items.value.length"
        class="p-4 space-y-3"
      >
        <USkeleton
          v-for="n in 4"
          :key="n"
          class="h-14 w-full"
        />
      </div>
      <EmptyState
        v-else-if="!list.items.value.length"
        icon="i-lucide-newspaper"
        :title="list.search.value ? 'Tidak ada artikel yang cocok.' : 'Belum ada artikel.'"
        :description="list.search.value ? undefined : 'Tulis artikel pertama, atau buat kunci API agar agen AI bisa menulis draf untukmu.'"
      />
      <ul
        v-else
        class="divide-y divide-default"
      >
        <li
          v-for="row in list.items.value"
          :key="row.id"
        >
          <NuxtLink
            :to="`/admin/blog/${row.id}`"
            class="flex items-center gap-3 px-4 py-3 hover:bg-elevated/50"
          >
            <div class="size-12 sm:w-20 sm:h-12 shrink-0 overflow-hidden rounded-md bg-elevated grid place-items-center">
              <img
                v-if="row.coverImageUrl"
                :src="row.coverImageUrl"
                alt=""
                loading="lazy"
                class="size-full object-cover"
              >
              <UIcon
                v-else
                name="i-lucide-image"
                class="size-5 text-dimmed"
              />
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-highlighted line-clamp-2 sm:truncate">
                {{ row.title }}
              </p>
              <p class="text-xs text-muted truncate">
                {{ subline(row) }}
              </p>
            </div>
            <UBadge
              v-if="row.queuePosition"
              color="info"
              variant="soft"
              :label="`Antrean #${row.queuePosition}`"
              class="hidden sm:inline-flex"
            />
            <UBadge
              :color="badge(row).color"
              variant="subtle"
              :label="badge(row).label"
            />
          </NuxtLink>
        </li>
      </ul>
    </UCard>
    <div
      v-if="list.pageCount.value > 1"
      class="flex justify-center mt-4"
    >
      <UPagination
        v-model:page="list.page.value"
        :total="list.total.value"
        :items-per-page="list.limit.value"
      />
    </div>
  </div>
</template>
