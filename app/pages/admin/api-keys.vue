<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { API_KEY_SCOPES, type ApiKeyScope } from '#shared/utils/api-keys'

interface Row { id: string, name: string, prefix: string, scopes: string[], createdByName: string | null, expiresAt: string | null, lastUsedAt: string | null, lastUsedIp: string | null, revokedAt: string | null, createdAt: string }

definePageMeta({ layout: 'admin' })
useHead({ title: 'Kunci API' })
const toast = useToast()
const auth = useStaffAuth()
const { confirm } = useConfirmDialog()
const canWrite = computed(() => auth.hasPermission('api-keys.write'))
const siteUrl = useRuntimeConfig().public.siteUrl.replace(/\/+$/, '')
const rows = ref<Row[] | null>(null)
async function refresh() {
  rows.value = (await apiFetch<{ items: Row[] }>('/api/admin/api-keys')).items
}
onMounted(refresh)

const SCOPE_LABELS: Record<ApiKeyScope, { label: string, description: string }> = {
  'blog.read': { label: 'Baca blog', description: 'Melihat artikel, kategori dan tag, termasuk draf.' },
  'blog.write': { label: 'Tulis blog', description: 'Membuat, mengubah, menerbitkan dan menghapus artikel; mengunggah gambar.' }
}
const scopeLabel = (scope: string) => SCOPE_LABELS[scope as ApiKeyScope]?.label ?? scope
// Only scopes this staff member holds can be given to a key.
const grantable = computed(() => API_KEY_SCOPES.filter(scope => auth.hasPermission(scope)))

const columns: TableColumn<Row>[] = [
  { accessorKey: 'name', header: 'Nama' },
  { accessorKey: 'scopes', header: 'Akses' },
  { accessorKey: 'lastUsedAt', header: 'Terakhir dipakai' },
  { accessorKey: 'status', header: 'Status' },
  { accessorKey: 'actions', header: '' }
]
function status(row: Row) {
  if (row.revokedAt) return { label: 'Dicabut', color: 'neutral' as const }
  if (row.expiresAt && new Date(row.expiresAt) <= new Date()) return { label: 'Kedaluwarsa', color: 'warning' as const }
  return { label: 'Aktif', color: 'success' as const }
}

const open = ref(false)
const form = reactive({ name: '', scopes: ['blog.read', 'blog.write'] as ApiKeyScope[], expiry: 'never' })
const expiryItems = [
  { value: 'never', label: 'Tidak pernah' },
  { value: '30', label: '30 hari' },
  { value: '90', label: '90 hari' },
  { value: '365', label: '1 tahun' }
]
const saving = ref(false)
const created = ref<{ key: string, name: string } | null>(null)
function startCreate() {
  Object.assign(form, { name: '', scopes: [...grantable.value], expiry: 'never' })
  open.value = true
}
async function create() {
  saving.value = true
  try {
    const result = await apiFetch<{ key: string }>('/api/admin/api-keys', {
      method: 'POST',
      body: { name: form.name, scopes: form.scopes, expiresInDays: form.expiry === 'never' ? null : Number(form.expiry) }
    })
    open.value = false
    created.value = { key: result.key, name: form.name }
    await refresh()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Kunci gagal dibuat.'), color: 'error' })
  } finally {
    saving.value = false
  }
}
async function revoke(row: Row) {
  if (!await confirm({ title: `Cabut kunci ${row.name}?`, description: 'Agen atau skrip yang memakai kunci ini langsung berhenti bisa masuk. Tidak bisa dibatalkan.', color: 'error', confirmLabel: 'Cabut' })) return
  try {
    await apiFetch(`/api/admin/api-keys/${row.id}/revoke`, { method: 'POST' })
    toast.add({ title: 'Kunci dicabut.', color: 'success' })
    await refresh()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Kunci gagal dicabut.'), color: 'error' })
  }
}
async function remove(row: Row) {
  try {
    await apiFetch(`/api/admin/api-keys/${row.id}`, { method: 'DELETE' })
    await refresh()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Kunci gagal dihapus.'), color: 'error' })
  }
}
</script>

<template>
  <div class="max-w-5xl">
    <CommandBar
      title="Kunci API"
      description="Untuk agen AI atau skrip yang bekerja di area admin, misalnya menulis draf blog. Terpisah dari akun kreator."
    >
      <UButton
        v-if="canWrite && grantable.length"
        icon="i-lucide-plus"
        label="Buat kunci"
        @click="startCreate"
      />
    </CommandBar>
    <UAlert
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      class="mb-4"
      title="Cara memakai"
    >
      <template #description>
        <p>
          Kirim kunci di header <code class="text-xs">Authorization: Bearer sza_…</code> ke
          <code class="text-xs break-all">{{ siteUrl }}/api/admin-api/v1</code>. Alamat itu juga menampilkan daftar yang bisa dipanggil kunci tersebut.
          Artikel baru masuk sebagai draf, lalu terbit otomatis satu per hari jam 08.00 WIB.
        </p>
      </template>
    </UAlert>
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <AdminTable
        :data="rows ?? []"
        :columns="columns"
        :loading="!rows"
        empty="Belum ada kunci API."
      >
        <template #name-cell="{ row }">
          <p class="font-medium">
            {{ row.original.name }}
          </p>
          <p class="text-xs text-muted font-mono">
            {{ row.original.prefix }}…
          </p>
          <p class="text-xs text-dimmed">
            Dibuat {{ formatDate(row.original.createdAt) }}{{ row.original.createdByName ? ` oleh ${row.original.createdByName}` : '' }}
          </p>
        </template>
        <template #scopes-cell="{ row }">
          <div class="flex flex-wrap gap-1">
            <UBadge
              v-for="scope in row.original.scopes"
              :key="scope"
              size="sm"
              color="neutral"
              variant="soft"
              :label="scopeLabel(scope)"
            />
          </div>
        </template>
        <template #lastUsedAt-cell="{ row }">
          <span v-if="row.original.lastUsedAt">{{ formatRelative(row.original.lastUsedAt) }}</span>
          <span
            v-else
            class="text-muted"
          >Belum pernah</span>
          <p
            v-if="row.original.expiresAt && !row.original.revokedAt"
            class="text-xs text-dimmed"
          >
            Berlaku sampai {{ formatDate(row.original.expiresAt) }}
          </p>
        </template>
        <template #status-cell="{ row }">
          <UBadge
            size="sm"
            variant="subtle"
            :color="status(row.original).color"
            :label="status(row.original).label"
          />
        </template>
        <template #actions-cell="{ row }">
          <div
            v-if="canWrite"
            class="flex justify-end"
          >
            <UButton
              v-if="!row.original.revokedAt"
              size="xs"
              color="error"
              variant="ghost"
              label="Cabut"
              @click="revoke(row.original)"
            />
            <UButton
              v-else
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-trash-2"
              aria-label="Hapus dari daftar"
              @click="remove(row.original)"
            />
          </div>
        </template>
      </AdminTable>
    </UCard>

    <FormSlideover
      v-model:open="open"
      title="Kunci API baru"
      submit-label="Buat kunci"
      :loading="saving"
      @submit="create"
    >
      <div class="space-y-4">
        <UFormField
          label="Nama"
          description="Agar mudah dikenali, misalnya nama agen atau skripnya."
          required
        >
          <UInput
            v-model="form.name"
            :maxlength="80"
            placeholder="Contoh: Agen penulis blog"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Akses"
          description="Kunci hanya bisa melakukan yang dicentang."
        >
          <UCheckboxGroup
            v-model="form.scopes"
            :items="grantable.map(scope => ({ value: scope, label: SCOPE_LABELS[scope].label, description: SCOPE_LABELS[scope].description }))"
          />
        </UFormField>
        <UFormField label="Berlaku">
          <USelect
            v-model="form.expiry"
            :items="expiryItems"
            class="w-48"
          />
        </UFormField>
      </div>
    </FormSlideover>

    <UModal
      :open="!!created"
      title="Salin kunci sekarang"
      description="Demi keamanan, kunci ini hanya ditampilkan sekali. Simpan di tempat aman, misalnya pengaturan rahasia agenmu."
      :dismissible="false"
      @update:open="(value) => { if (!value) created = null }"
    >
      <template #body>
        <div class="space-y-3">
          <p class="text-sm text-muted">
            {{ created?.name }}
          </p>
          <div class="flex items-center gap-2 rounded-md bg-elevated p-3">
            <code class="text-sm break-all flex-1">{{ created?.key }}</code>
            <CopyButton
              v-if="created"
              :text="created.key"
              icon-only
            />
          </div>
        </div>
      </template>
      <template #footer>
        <UButton
          block
          label="Sudah saya simpan"
          @click="created = null"
        />
      </template>
    </UModal>
  </div>
</template>
