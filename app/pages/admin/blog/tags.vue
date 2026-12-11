<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

interface Row { id: string, slug: string, name: string, postCount: number }

definePageMeta({ layout: 'admin' })
useHead({ title: 'Tag blog' })
const toast = useToast()
const auth = useStaffAuth()
const { confirm } = useConfirmDialog()
const canWrite = computed(() => auth.hasPermission('blog.write'))
const list = useServerList<Row>('/api/admin/blog/tags', { limit: 50 })
onMounted(list.refresh)

const columns: TableColumn<Row>[] = [
  { accessorKey: 'name', header: 'Tag' },
  { accessorKey: 'postCount', header: 'Artikel' },
  { accessorKey: 'actions', header: '' }
]

const open = ref(false)
const editing = ref<Row | null>(null)
const form = reactive({ name: '', slug: '' })
const saving = ref(false)
function edit(row: Row | null) {
  editing.value = row
  Object.assign(form, row ? { name: row.name, slug: row.slug } : { name: '', slug: '' })
  open.value = true
}
async function save() {
  saving.value = true
  try {
    const body = { name: form.name, slug: form.slug.trim() || undefined }
    if (editing.value) await apiFetch(`/api/admin/blog/tags/${editing.value.id}`, { method: 'PATCH', body })
    else await apiFetch('/api/admin/blog/tags', { method: 'POST', body })
    open.value = false
    await list.refresh()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Tag gagal disimpan.'), color: 'error' })
  } finally {
    saving.value = false
  }
}
async function remove(row: Row) {
  if (!await confirm({ title: `Hapus tag ${row.name}?`, description: row.postCount ? `Tag dilepas dari ${row.postCount} artikel. Artikelnya tetap ada.` : undefined, color: 'error', confirmLabel: 'Hapus' })) return
  try {
    await apiFetch(`/api/admin/blog/tags/${row.id}`, { method: 'DELETE' })
    await list.refresh()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Tag gagal dihapus.'), color: 'error' })
  }
}
</script>

<template>
  <div class="max-w-4xl">
    <CommandBar
      title="Tag blog"
      description="Tag dibuat otomatis saat ditulis di artikel. Di sini kamu bisa merapikan nama dan alamatnya."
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
        label="Tag baru"
        @click="edit(null)"
      />
    </CommandBar>
    <UInput
      v-model="list.search.value"
      icon="i-lucide-search"
      placeholder="Cari tag"
      class="w-full mb-4"
    />
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <AdminTable
        :data="list.items.value"
        :columns="columns"
        :loading="list.status.value === 'loading'"
        empty="Belum ada tag."
      >
        <template #name-cell="{ row }">
          <p class="font-medium">
            {{ row.original.name }}
          </p>
          <p class="text-xs text-muted">
            /blog/tag/{{ row.original.slug }}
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
    <FormSlideover
      v-model:open="open"
      :title="editing ? `Ubah ${editing.name}` : 'Tag baru'"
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
            :maxlength="50"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Alamat"
          :description="`/blog/tag/${form.slug || '…'} · kosongkan untuk dibuat dari nama.`"
        >
          <UInput
            v-model="form.slug"
            placeholder="dibuat-dari-nama"
            class="w-full"
          />
        </UFormField>
      </div>
    </FormSlideover>
  </div>
</template>
