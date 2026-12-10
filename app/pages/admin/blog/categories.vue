<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

interface Row { id: string, slug: string, name: string, description: string | null, metaTitle: string | null, metaDescription: string | null, order: number, postCount: number }

definePageMeta({ layout: 'admin' })
useHead({ title: 'Kategori blog' })
const toast = useToast()
const auth = useStaffAuth()
const { confirm } = useConfirmDialog()
const canWrite = computed(() => auth.hasPermission('blog.write'))
const rows = ref<Row[] | null>(null)
async function refresh() {
  rows.value = (await apiFetch<{ items: Row[] }>('/api/admin/blog/categories')).items
}
onMounted(refresh)

const columns: TableColumn<Row>[] = [
  { accessorKey: 'name', header: 'Kategori' },
  { accessorKey: 'postCount', header: 'Artikel' },
  { accessorKey: 'order', header: 'Urutan' },
  { accessorKey: 'actions', header: '' }
]

const open = ref(false)
const editing = ref<Row | null>(null)
const form = reactive({ name: '', slug: '', description: '', metaTitle: '', metaDescription: '', order: 0 })
const saving = ref(false)
function edit(row: Row | null) {
  editing.value = row
  Object.assign(form, row
    ? { name: row.name, slug: row.slug, description: row.description ?? '', metaTitle: row.metaTitle ?? '', metaDescription: row.metaDescription ?? '', order: row.order }
    : { name: '', slug: '', description: '', metaTitle: '', metaDescription: '', order: rows.value?.length ?? 0 })
  open.value = true
}
async function save() {
  saving.value = true
  try {
    const body = { name: form.name, slug: form.slug.trim() || undefined, description: form.description || null, metaTitle: form.metaTitle || null, metaDescription: form.metaDescription || null, order: Number(form.order) || 0 }
    if (editing.value) await apiFetch(`/api/admin/blog/categories/${editing.value.id}`, { method: 'PATCH', body })
    else await apiFetch('/api/admin/blog/categories', { method: 'POST', body })
    open.value = false
    await refresh()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Kategori gagal disimpan.'), color: 'error' })
  } finally {
    saving.value = false
  }
}
async function remove(row: Row) {
  const description = row.postCount ? `${row.postCount} artikel di kategori ini tetap ada, hanya jadi tanpa kategori.` : undefined
  if (!await confirm({ title: `Hapus kategori ${row.name}?`, description, color: 'error', confirmLabel: 'Hapus' })) return
  try {
    await apiFetch(`/api/admin/blog/categories/${row.id}`, { method: 'DELETE' })
    open.value = false
    await refresh()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Kategori gagal dihapus.'), color: 'error' })
  }
}
</script>

<template>
  <div class="max-w-4xl">
    <CommandBar
      title="Kategori blog"
      description="Setiap kategori punya halaman sendiri di /blog/kategori/… yang ikut masuk sitemap."
    >
      <UButton
        to="/admin/blog"
        color="neutral"
        variant="ghost"
        icon="i-lucide-arrow-left"
        label="Artikel"
        class="hidden sm:inline-flex"
      />
      <UButton
        v-if="canWrite"
        icon="i-lucide-plus"
        label="Kategori baru"
        @click="edit(null)"
      />
    </CommandBar>
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <AdminTable
        :data="rows ?? []"
        :columns="columns"
        :loading="!rows"
        empty="Belum ada kategori."
      >
        <template #name-cell="{ row }">
          <p class="font-medium">
            {{ row.original.name }}
          </p>
          <p class="text-xs text-muted">
            /blog/kategori/{{ row.original.slug }}
          </p>
        </template>
        <template #actions-cell="{ row }">
          <div
            v-if="canWrite"
            class="flex justify-end"
          >
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-pencil"
              aria-label="Ubah"
              @click="edit(row.original)"
            />
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              aria-label="Hapus"
              @click="remove(row.original)"
            />
          </div>
        </template>
      </AdminTable>
    </UCard>
    <FormSlideover
      v-model:open="open"
      :title="editing ? `Ubah ${editing.name}` : 'Kategori baru'"
      :loading="saving"
      @submit="save"
    >
      <div class="space-y-4">
        <UFormField
          label="Nama"
          required
        >
          <UInput
            v-model="form.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Alamat"
          :description="`/blog/kategori/${form.slug || '…'} · kosongkan untuk dibuat dari nama.`"
        >
          <UInput
            v-model="form.slug"
            placeholder="dibuat-dari-nama"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Deskripsi"
          description="Tampil di atas daftar artikel kategori ini."
        >
          <UTextarea
            v-model="form.description"
            :rows="3"
            :maxlength="500"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Judul SEO"
          :hint="`${form.metaTitle.length}/70`"
        >
          <UInput
            v-model="form.metaTitle"
            :maxlength="70"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Deskripsi SEO"
          :hint="`${form.metaDescription.length}/170`"
        >
          <UTextarea
            v-model="form.metaDescription"
            :rows="2"
            :maxlength="170"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Urutan"
          description="Angka kecil tampil lebih dulu."
        >
          <UInput
            v-model.number="form.order"
            type="number"
            min="0"
            class="w-32"
          />
        </UFormField>
      </div>
    </FormSlideover>
  </div>
</template>
