<script setup lang="ts">
/**
 * Pengaturan → API & MCP: personal keys for /api/v1 and /api/mcp (plan feature apiAccess, owner only), with
 * copy-ready settings for AI assistants and the list of API addresses. Advanced by nature, so it stays out of the
 * newcomer path: it lives under Pengaturan only.
 */
interface KeyRow { id: string, name: string, hint: string, createdByName: string | null, lastUsedAt: string | null, createdAt: string }

definePageMeta({ layout: 'creator' })
const { t, locale } = useI18n()
const entitlements = useEntitlements()
const toast = useToast()
const { confirm } = useConfirmDialog()
useHead({ title: () => t('developer.title') })

const origin = useRequestURL().origin
const mcpUrl = `${origin}/api/mcp`
const apiBase = `${origin}/api/v1`

const keys = ref<KeyRow[]>([])
const loading = ref(true)
const locked = computed(() => entitlements.data.value !== null && !entitlements.has('apiAccess'))

async function load() {
  if (locked.value) return
  loading.value = true
  try {
    keys.value = (await apiFetch<{ items: KeyRow[] }>('/api/app/api-keys')).items
  } catch (caught) {
    if (!entitlements.handlePlanError(caught)) toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  await entitlements.load()
  await load()
})

const createOpen = ref(false)
const newName = ref('')
const creating = ref(false)
const freshKey = ref<string | null>(null)
async function create() {
  creating.value = true
  try {
    const result = await apiFetch<{ key: string, item: KeyRow }>('/api/app/api-keys', { method: 'POST', body: { name: newName.value || t('developer.defaultName') } })
    freshKey.value = result.key
    keys.value = [result.item, ...keys.value]
    newName.value = ''
  } catch (caught) {
    if (!entitlements.handlePlanError(caught)) toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    creating.value = false
  }
}
function closeCreate() {
  createOpen.value = false
  freshKey.value = null
}

async function revoke(row: KeyRow) {
  if (!await confirm({ title: t('developer.revokeTitle', { name: row.name }), description: t('developer.revokeBody'), confirmLabel: t('developer.revoke'), color: 'error' })) return
  try {
    await apiFetch(`/api/app/api-keys/${row.id}`, { method: 'DELETE' })
    keys.value = keys.value.filter(k => k.id !== row.id)
    toast.add({ title: t('developer.revoked'), color: 'success' })
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  }
}

const mcpConfig = (key = 'sz_…') => JSON.stringify({ mcpServers: { socialz: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${key}` } } } }, null, 2)
const curlExample = `curl ${apiBase}/accounts \\\n  -H "Authorization: Bearer sz_…"`

const ENDPOINTS = [
  { method: 'GET', path: '/accounts', key: 'accounts' },
  { method: 'GET', path: '/posts', key: 'listPosts' },
  { method: 'POST', path: '/posts', key: 'createPost' },
  { method: 'GET', path: '/posts/:id', key: 'getPost' },
  { method: 'DELETE', path: '/posts/:id', key: 'deletePost' },
  { method: 'GET', path: '/links', key: 'listLinks' },
  { method: 'POST', path: '/links', key: 'createLink' },
  { method: 'GET', path: '/media', key: 'listMedia' },
  { method: 'POST', path: '/media', key: 'uploadMedia' },
  { method: 'POST', path: '/media/:id/complete', key: 'completeMedia' },
  { method: 'GET', path: '/media/:id', key: 'getMedia' }
] as const

const when = (iso: string) => new Intl.DateTimeFormat(locale.value === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
</script>

<template>
  <div class="w-full max-w-3xl mx-auto space-y-6">
    <CommandBar
      :title="t('developer.title')"
      :description="t('developer.subtitle')"
    />

    <LockedFeatureCard
      v-if="locked"
      :title="t('developer.locked')"
      :body="t('developer.lockedBody')"
      :points="[{ icon: 'i-lucide-bot', text: t('developer.point1') }, { icon: 'i-lucide-workflow', text: t('developer.point2') }]"
    />

    <template v-else>
      <UCard>
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-semibold text-highlighted">
              {{ t('developer.keysTitle') }}
            </p>
            <p class="text-sm text-muted mt-0.5">
              {{ t('developer.keysHint') }}
            </p>
          </div>
          <UButton
            icon="i-lucide-plus"
            :label="t('developer.create')"
            @click="createOpen = true"
          />
        </div>
        <div
          v-if="loading"
          class="space-y-2 mt-4"
        >
          <USkeleton
            v-for="n in 2"
            :key="n"
            class="h-12"
          />
        </div>
        <p
          v-else-if="!keys.length"
          class="mt-4 rounded-md bg-elevated/70 px-3 py-3 text-sm text-muted"
        >
          {{ t('developer.empty') }}
        </p>
        <ul
          v-else
          class="mt-4 divide-y divide-default"
        >
          <li
            v-for="row in keys"
            :key="row.id"
            class="flex items-center justify-between gap-3 py-3"
          >
            <div class="min-w-0">
              <p class="text-sm font-medium text-highlighted truncate">
                {{ row.name }} <span class="font-mono text-xs text-muted">{{ row.hint }}</span>
              </p>
              <p class="text-xs text-muted">
                {{ t('developer.madeBy', { name: row.createdByName ?? '—', when: when(row.createdAt) }) }}
                · {{ row.lastUsedAt ? t('developer.lastUsed', { when: when(row.lastUsedAt) }) : t('developer.neverUsed') }}
              </p>
            </div>
            <UButton
              color="error"
              variant="ghost"
              size="sm"
              :label="t('developer.revoke')"
              @click="revoke(row)"
            />
          </li>
        </ul>
      </UCard>

      <UCard>
        <p class="font-semibold text-highlighted">
          {{ t('developer.mcpTitle') }}
        </p>
        <p class="text-sm text-muted mt-0.5">
          {{ t('developer.mcpHint') }}
        </p>
        <div class="mt-4 flex items-center gap-2">
          <UInput
            :model-value="mcpUrl"
            readonly
            class="flex-1 font-mono"
          />
          <CopyButton
            :text="mcpUrl"
            :label="t('developer.copy')"
          />
        </div>
        <p class="text-xs text-muted mt-3 mb-1.5">
          {{ t('developer.mcpConfig') }}
        </p>
        <pre class="overflow-x-auto rounded-md bg-elevated px-3 py-2 text-xs leading-relaxed">{{ mcpConfig() }}</pre>
        <p class="text-xs text-muted mt-2">
          {{ t('developer.mcpTools') }}
        </p>
      </UCard>

      <UCard>
        <p class="font-semibold text-highlighted">
          {{ t('developer.apiTitle') }}
        </p>
        <p class="text-sm text-muted mt-0.5">
          {{ t('developer.apiHint') }}
        </p>
        <pre class="mt-4 overflow-x-auto rounded-md bg-elevated px-3 py-2 text-xs leading-relaxed">{{ curlExample }}</pre>
        <ul class="mt-4 divide-y divide-default text-sm">
          <li
            v-for="ep in ENDPOINTS"
            :key="`${ep.method}${ep.path}`"
            class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2"
          >
            <UBadge
              :label="ep.method"
              variant="subtle"
              :color="ep.method === 'GET' ? 'neutral' : ep.method === 'DELETE' ? 'error' : 'primary'"
              size="sm"
              class="w-16 justify-center font-mono"
            />
            <code class="font-mono text-xs text-highlighted">/api/v1{{ ep.path }}</code>
            <span class="w-full text-xs text-muted sm:w-auto sm:flex-1 sm:text-right">{{ t(`developer.endpoint.${ep.key}`) }}</span>
          </li>
        </ul>
        <p class="text-xs text-muted mt-3">
          {{ t('developer.apiRules') }}
        </p>
      </UCard>
    </template>

    <UModal
      :open="createOpen"
      :title="freshKey ? t('developer.createdTitle') : t('developer.create')"
      :description="freshKey ? t('developer.createdBody') : t('developer.createHint')"
      @update:open="(open: boolean) => !open && closeCreate()"
    >
      <template #body>
        <div
          v-if="freshKey"
          class="space-y-3"
        >
          <div class="flex items-center gap-2">
            <UInput
              :model-value="freshKey"
              readonly
              class="flex-1 font-mono"
            />
            <CopyButton
              :text="freshKey"
              :label="t('developer.copy')"
              color="primary"
              variant="solid"
            />
          </div>
          <p class="text-xs text-muted">
            {{ t('developer.mcpConfig') }}
          </p>
          <pre class="overflow-x-auto rounded-md bg-elevated px-3 py-2 text-xs">{{ mcpConfig(freshKey) }}</pre>
          <CopyButton
            :text="mcpConfig(freshKey)"
            :label="t('developer.copyConfig')"
            block
          />
        </div>
        <form
          v-else
          class="space-y-4"
          @submit.prevent="create"
        >
          <UFormField :label="t('developer.nameLabel')">
            <UInput
              v-model="newName"
              :placeholder="t('developer.namePlaceholder')"
              maxlength="60"
              class="w-full"
              autofocus
            />
          </UFormField>
          <UButton
            type="submit"
            block
            :loading="creating"
            :label="t('developer.create')"
          />
        </form>
      </template>
      <template
        v-if="freshKey"
        #footer
      >
        <UButton
          block
          color="neutral"
          variant="outline"
          :label="t('developer.done')"
          @click="closeCreate"
        />
      </template>
    </UModal>
  </div>
</template>
