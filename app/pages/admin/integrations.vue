<script setup lang="ts">
import type { CredentialProvider } from '#shared/utils/credentials'
import { MASKED_SECRET } from '#shared/utils/settings'

type Source = 'database' | 'env' | 'none'
interface Field { key: string, env: string, label: string, secret: boolean, hint?: string, source: Source, value: string }
interface Provider extends Omit<CredentialProvider, 'fields'> { configured: boolean, fields: Field[] }

definePageMeta({ layout: 'admin' })
useHead({ title: 'Integrasi' })
const toast = useToast()
const auth = useStaffAuth()
const canWrite = computed(() => auth.hasPermission('settings.write'))

const providers = ref<Provider[] | null>(null)
const form = reactive<Record<string, string>>({})
async function load() {
  const response = await apiFetch<{ providers: Provider[] }>('/api/admin/integrations')
  providers.value = response.providers
  for (const provider of response.providers) for (const field of provider.fields) form[field.key] = field.value
}
onMounted(load)

const SECTIONS = [
  { key: 'login', title: 'Login kreator', description: 'Tombol masuk dan daftar dengan akun lain. Tombolnya muncul sendiri begitu kuncinya lengkap.' },
  { key: 'security', title: 'Keamanan', description: 'Pemeriksaan anti-bot di formulir publik, kreator dan admin.' },
  { key: 'channels', title: 'Media sosial', description: 'Aplikasi developer tiap platform. Platform tanpa kunci tampil "Segera hadir" di aplikasi kreator.' }
] as const
const bySection = (key: string) => providers.value?.filter(p => p.section === key) ?? []

const SOURCE: Record<Source, { label: string, color: 'success' | 'info' | 'neutral' }> = {
  database: { label: 'Tersimpan di sini', color: 'success' },
  env: { label: 'Dari env server', color: 'info' },
  none: { label: 'Kosong', color: 'neutral' }
}
function status(provider: Provider) {
  if (!provider.configured) return { label: 'Belum diatur', color: 'neutral' as const }
  return provider.fields.some(f => f.source === 'env') ? { label: 'Aktif (env)', color: 'info' as const } : { label: 'Aktif', color: 'success' as const }
}
const dirty = (provider: Provider) => provider.fields.some(field => (form[field.key] ?? '') !== field.value)

const saving = ref<string | null>(null)
async function save(provider: Provider) {
  saving.value = provider.id
  try {
    await apiFetch('/api/admin/integrations', { method: 'PATCH', body: { values: Object.fromEntries(provider.fields.map(f => [f.key, form[f.key] ?? ''])) } })
    toast.add({ title: `${provider.label} disimpan.`, description: 'Berlaku dalam satu menit di semua server.', color: 'success' })
    await load()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Gagal menyimpan.'), color: 'error' })
  } finally {
    saving.value = null
  }
}
function clearField(field: Field) {
  form[field.key] = ''
}
</script>

<template>
  <div class="space-y-8">
    <CommandBar
      title="Integrasi"
      description="Kunci login sosial, Turnstile dan aplikasi media sosial, disimpan terenkripsi di database. Kolom kosong memakai variabel env server dengan nama yang sama."
    />

    <USkeleton
      v-if="!providers"
      class="h-96 w-full"
    />
    <section
      v-for="section in SECTIONS"
      v-else
      :key="section.key"
      class="space-y-3"
    >
      <div>
        <h2 class="font-semibold text-highlighted">
          {{ section.title }}
        </h2>
        <p class="text-sm text-muted">
          {{ section.description }}
        </p>
      </div>
      <div class="grid gap-4 xl:grid-cols-2">
        <UCard
          v-for="provider in bySection(section.key)"
          :key="provider.id"
          :ui="{ body: 'space-y-4' }"
        >
          <div class="flex items-start gap-3">
            <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-elevated">
              <UIcon
                :name="provider.icon"
                class="size-5"
              />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <p class="font-semibold text-highlighted">
                  {{ provider.label }}
                </p>
                <UBadge
                  size="sm"
                  variant="subtle"
                  :color="status(provider).color"
                  :label="status(provider).label"
                />
              </div>
              <p class="text-sm text-muted">
                {{ provider.description }}
              </p>
            </div>
            <UButton
              :to="provider.consoleUrl"
              target="_blank"
              rel="noopener"
              size="xs"
              color="neutral"
              variant="ghost"
              trailing-icon="i-lucide-external-link"
              label="Konsol"
            />
          </div>

          <div
            v-if="provider.callbacks.length"
            class="space-y-1.5"
          >
            <p class="text-xs font-medium text-muted">
              Daftarkan alamat ini di konsol {{ provider.label }}
            </p>
            <div
              v-for="url in provider.callbacks"
              :key="url"
              class="flex items-center gap-2 rounded-md bg-elevated px-3 py-1.5"
            >
              <code class="min-w-0 flex-1 truncate text-xs">{{ url }}</code>
              <CopyButton
                :text="url"
                label="Salin"
              />
            </div>
          </div>

          <form
            class="space-y-3"
            @submit.prevent="save(provider)"
          >
            <UFormField
              v-for="field in provider.fields"
              :key="field.key"
              :label="field.label"
              :hint="SOURCE[field.source].label"
              :help="field.hint ? `${field.hint} Env: ${field.env}` : `Env: ${field.env}`"
              :ui="{ hint: field.source === 'none' ? 'text-dimmed' : field.source === 'env' ? 'text-info' : 'text-success' }"
            >
              <div class="flex gap-2">
                <UInput
                  v-model="form[field.key]"
                  :type="field.secret ? 'password' : 'text'"
                  :placeholder="field.source === 'env' ? 'Memakai nilai dari env' : ''"
                  autocomplete="off"
                  :disabled="!canWrite"
                  class="w-full font-mono"
                />
                <UButton
                  v-if="canWrite && field.secret && form[field.key] === MASKED_SECRET"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-x"
                  aria-label="Hapus nilai tersimpan"
                  @click="clearField(field)"
                />
              </div>
            </UFormField>
            <div
              v-if="canWrite"
              class="flex justify-end"
            >
              <UButton
                type="submit"
                :disabled="!dirty(provider)"
                :loading="saving === provider.id"
                label="Simpan"
              />
            </div>
          </form>
        </UCard>
      </div>
    </section>
  </div>
</template>
