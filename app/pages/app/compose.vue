<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import { defaultFormat } from '#shared/channels/formats'
import { CHANNELS, PLATFORM_META } from '#shared/channels/registry'
import type { Issue, MediaMeta, Platform, PostFormat, TikTokOptions } from '#shared/channels/types'
import { countCaption, validateTarget } from '#shared/channels/validate'
import type { Aspect } from '#shared/media/edit-spec'
import { suggestAspect } from '#shared/media/presets'
import type { MediaView } from '#shared/media/types'
import { CONTENT_PILLARS, IDEA_TITLE_MAX, PILLAR_META, type ContentPillar, type IdeaDetail } from '#shared/utils/planner'
import type { SuccessChoice } from '~/components/ComposeSuccessSheet.vue'
import type { UploadItem } from '~/components/MediaUploader.vue'
import { slotLabel } from '~/utils/compose-when'
import type { ComposeDraft } from '~/utils/compose-draft'
import { newAccountIds, rememberComposeReturn, takeComposeReturn } from '~/utils/compose-return'
import type { LinkRow } from '~/pages/app/links/index.vue'

interface Account { id: string, platform: Platform, username: string | null, avatarUrl: string | null, status: string }
interface TargetOptions { captionOverride: string, format: PostFormat | null, firstComment: string, altText: string, tiktok: TikTokOptions }

definePageMeta({ layout: 'creator' })
const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const toast = useToast()
const auth = useCreatorAuth()
const entitlements = useEntitlements()
const { spark } = useCelebrate()
const moments = useMoments()
const productLinks = useAddProductLink()
const formatLabel = useFormatLabel()

const editId = typeof route.query.post === 'string' ? route.query.post : null
const duplicateId = typeof route.query.duplicate === 'string' ? route.query.duplicate : null
// Bank Ide → "Jadikan postingan": saving the post takes the idea out of the bank.
const ideaId = !editId && !duplicateId && typeof route.query.idea === 'string' ? route.query.idea : null
const mediaParam = typeof route.query.media === 'string' ? route.query.media : null
// Postingan → Template → "Pakai di postingan": the caption starts as the template.
const templateParam = !editId && !duplicateId && !ideaId && typeof route.query.template === 'string' ? route.query.template : null
const fromIdea = ref<Pick<IdeaDetail, 'id' | 'title' | 'note'> | null>(null)
useHead({ title: () => editId ? t('composer.editTitle') : t('composer.title') })

const tz = computed(() => auth.profile.value?.displayTimezone ?? 'Asia/Jakarta')
const accounts = ref<Account[]>([])
const activeAccounts = computed(() => accounts.value.filter(a => a.status === 'active'))
const selected = ref<string[]>([])
const caption = ref('')
const media = ref<UploadItem[]>([])
const uploader = useTemplateRef<{ edit: (key: string, aspect?: Aspect) => Promise<void> }>('uploader')
const captionField = useTemplateRef<{ textareaRef?: HTMLTextAreaElement }>('captionField')
const scheduleButton = useTemplateRef<{ $el: HTMLElement }>('scheduleButton')
const options = reactive<Record<string, TargetOptions>>({})
const slot = ref(suggestedSlot(tz.value))
// Calendar: tapping an empty day opens the composer on that date.
if (typeof route.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.date)) slot.value = { ...slot.value, date: route.query.date }
const loading = ref(true)
const submitting = ref<null | 'schedule' | 'now' | 'draft'>(null)
const serverIssues = ref<(Issue & { socialAccountId?: string })[]>([])
const pillar = ref<ContentPillar | 'none'>('none')
const pillarItems = computed(() => [{ value: 'none', label: t('planner.pillarNone') }, ...CONTENT_PILLARS.map(value => ({ value, label: t(PILLAR_META[value].labelKey), icon: PILLAR_META[value].icon }))])

// "Tambah link produk": the vault short link goes into the caption; publishing swaps in a per-post link (attribution).
const linkPickerOpen = ref(false)
function insertLink(link: { shortUrl: string | null }) {
  if (!link.shortUrl) return
  caption.value = caption.value.trimEnd() ? `${caption.value.trimEnd()}\n\n${link.shortUrl}` : link.shortUrl
}

function readyItem(picked: MediaView): UploadItem {
  return { key: picked.id, mediaId: picked.id, previewUrl: picked.url ?? picked.posterUrl, posterUrl: picked.posterUrl, kind: picked.kind, mime: picked.mime, bytes: picked.bytes, status: 'ready', progress: 100, error: null, width: picked.width, height: picked.height, durationMs: picked.durationMs }
}

/** Ready Galeri items by id, in the order given (ids that are gone or still processing are skipped). */
async function readyMedia(ids: string[]): Promise<UploadItem[]> {
  const views = await Promise.all(ids.map(id => apiFetch<MediaView>(`/api/app/media/${id}`).catch(() => null)))
  return views.filter((v): v is MediaView => v?.status === 'ready').map(readyItem)
}

// Threads takes one tag: the tag panel hands over a one-tag copy of the caption for every selected Threads account.
const selectedPlatforms = computed(() => [...new Set(selectedAccounts.value.map(a => a.platform))])
function applyThreadsVersion(text: string) {
  for (const account of selectedAccounts.value.filter(a => a.platform === 'threads')) ensureOptions(account.id).captionOverride = text
}

const emptyOptions = (): TargetOptions => ({ captionOverride: '', format: null, firstComment: '', altText: '', tiktok: {} })

function ensureOptions(id: string) {
  options[id] ??= emptyOptions()
  return options[id]!
}

// Autosave: the words are kept in this browser; a newer-than-a-week draft is offered back when the composer opens empty.
const draftStore = useComposeDraft(() => auth.profile.value?.workspace.id)
const pendingDraft = ref<ComposeDraft | null>(null)

const snapshot = computed(() => ({
  caption: caption.value,
  selected: selected.value,
  mediaIds: media.value.filter(m => m.mediaId && m.status === 'ready').map(m => m.mediaId as string),
  options: JSON.parse(JSON.stringify(options)) as Record<string, TargetOptions>,
  pillar: pillar.value as string,
  slot: { ...slot.value }
}))
const fingerprint = computed(() => JSON.stringify([snapshot.value.caption, snapshot.value.mediaIds, snapshot.value.options]))
const loadedFingerprint = ref('')
const submitted = ref(false)
const dirty = computed(() => !loading.value && !submitted.value && fingerprint.value !== loadedFingerprint.value)
// Leaving with unsaved work offers "Simpan draf": the post is kept as a draft and the navigation goes on.
const { allowNextLeave } = useUnsavedChanges(dirty, { saveDraft: () => submit('draft', { leaving: true }) })

watch(snapshot, (value) => {
  if (loading.value || submitted.value || !isFreshComposer({ edit: editId, duplicate: duplicateId, idea: ideaId, media: mediaParam })) return
  if (pendingDraft.value) {
    // Typing while the offer is showing answers it: the old draft waits in a backup until the composer is left.
    if (isDraftEmpty(value)) return
    draftStore.stash()
    pendingDraft.value = null
  }
  draftStore.save(value)
})

async function restoreDraft() {
  const draft = pendingDraft.value
  pendingDraft.value = null
  if (!draft) return
  caption.value = draft.caption
  pillar.value = (draft.pillar as ContentPillar | 'none') || 'none'
  const ids = draft.selected.filter(id => activeAccounts.value.some(a => a.id === id))
  if (ids.length) selected.value = ids
  for (const [id, saved] of Object.entries(draft.options)) {
    if (accounts.value.some(a => a.id === id)) Object.assign(ensureOptions(id), { ...saved, tiktok: saved.tiktok ?? {} })
  }
  if (draft.slot.date && new Date(toZonedIso(draft.slot.date, draft.slot.time, tz.value)).getTime() > Date.now()) slot.value = { ...draft.slot }
  media.value = await readyMedia(draft.mediaIds)
}
// "Tambah akun": Akun Sosial brings the creator back here once the account is connected. A blank composer keeps its
// work in the local draft (restored without asking on the way back); any other composer asks "Simpan draf?" on leaving.
const canManageAccounts = computed(() => auth.hasAbility('accounts.manage'))
function goAddAccount() {
  const fresh = isFreshComposer({ edit: editId, duplicate: duplicateId, idea: ideaId, media: mediaParam })
  rememberComposeReturn(route.fullPath, accounts.value.map(a => a.id))
  if (fresh) allowNextLeave()
  return navigateTo(localePath('/app/accounts'))
}

function discardDraft() {
  pendingDraft.value = null
  draftStore.clear()
}

onMounted(async () => {
  await entitlements.load()
  const channels = await apiFetch<{ items: Account[] }>('/api/app/channels')
  // Accounts that need reconnecting stay visible (greyed, with a way back) instead of vanishing.
  accounts.value = channels.items.filter(a => a.status === 'active' || a.status === 'needs_reauth')
  selected.value = activeAccounts.value.map(a => a.id) // smart default: post everywhere
  const sourceId = editId ?? duplicateId
  if (sourceId) {
    const post = await apiFetch<{ caption: string, scheduledAt: string | null, pillar: ContentPillar | null, media: { id: string, kind: 'image' | 'video', url: string | null, status: UploadItem['status'], width: number | null, height: number | null, durationMs: number | null }[], targets: { socialAccountId: string, format: PostFormat, captionOverride: string | null, options: { firstComment?: string, altText?: string, tiktok?: TikTokOptions } }[] }>(`/api/app/posts/${sourceId}`)
    caption.value = post.caption
    pillar.value = post.pillar ?? 'none'
    media.value = post.media.map(m => ({ key: m.id, mediaId: m.id, previewUrl: m.url, kind: m.kind, mime: m.kind === 'video' ? 'video/mp4' : 'image/jpeg', bytes: 0, status: m.status, progress: 100, error: null, width: m.width, height: m.height, durationMs: m.durationMs }))
    selected.value = post.targets.map(t => t.socialAccountId).filter(id => activeAccounts.value.some(a => a.id === id))
    for (const target of post.targets) Object.assign(ensureOptions(target.socialAccountId), { captionOverride: target.captionOverride ?? '', format: target.format, firstComment: target.options.firstComment ?? '', altText: target.options.altText ?? '', tiktok: target.options.tiktok ?? {} })
    if (editId && post.scheduledAt && new Date(post.scheduledAt) > new Date()) slot.value = zonedParts(new Date(post.scheduledAt), tz.value)
  } else if (ideaId) {
    // The idea's line opens the caption, its products follow as short links; the note stays a reminder above.
    const idea = await apiFetch<IdeaDetail>(`/api/app/planner/ideas/${ideaId}`).catch(() => null)
    if (idea?.status === 'open') {
      fromIdea.value = { id: idea.id, title: idea.title, note: idea.note }
      caption.value = [idea.title, ...idea.links.map(l => l.shortUrl).filter(Boolean)].join('\n\n')
      media.value = idea.media.filter(m => m.status === 'ready').map(readyItem)
      pillar.value = idea.pillar ?? 'none'
      if (idea.plannedOn && idea.plannedOn >= zonedParts(new Date(), tz.value).date) slot.value = { ...slot.value, date: idea.plannedOn }
    }
  } else if (mediaParam) {
    // Galeri Media → "Pakai di postingan": one id or a comma list, ready items only.
    media.value = await readyMedia(mediaParam.split(',').filter(Boolean).slice(0, 10))
  } else if (templateParam) {
    const list = await apiFetch<{ items: { id: string, name: string, caption: string }[] }>('/api/app/post-templates').catch(() => ({ items: [] }))
    const template = list.items.find(item => item.id === templateParam)
    if (template) {
      caption.value = template.caption
      toast.add({ title: t('postTemplates.fromTemplate', { name: template.name }), icon: 'i-lucide-bookmark-check', color: 'info' })
    }
  } else {
    pendingDraft.value = draftStore.read()
  }
  // Back from "Tambah akun": the draft comes back as it was, plus the accounts connected meanwhile.
  const back = takeComposeReturn()
  if (back) {
    if (pendingDraft.value) await restoreDraft()
    const added = newAccountIds(activeAccounts.value.map(a => a.id), back.knownAccountIds)
    if (added.length) {
      selected.value = [...new Set([...selected.value, ...added])]
      toast.add({ title: t('composer.accountAdded', { count: added.length }), icon: 'i-lucide-circle-check', color: 'success' })
    }
  }
  loadedFingerprint.value = fingerprint.value
  loading.value = false
})

const selectedAccounts = computed(() => accounts.value.filter(a => selected.value.includes(a.id)))
const mediaMetas = computed<MediaMeta[]>(() => media.value.map(m => ({ kind: m.kind, mime: m.mime, bytes: m.bytes, width: m.width, height: m.height, durationMs: m.durationMs })))
const mediaBusy = computed(() => media.value.some(m => m.status === 'uploading' || m.status === 'processing'))
const mediaFailed = computed(() => media.value.some(m => m.status === 'failed'))
const tiktokAccounts = computed(() => selectedAccounts.value.filter(a => a.platform === 'tiktok'))
const videoSeconds = computed(() => {
  const video = media.value.find(m => m.kind === 'video')
  return video?.durationMs ? video.durationMs / 1000 : null
})

function formatFor(account: Account): PostFormat {
  return ensureOptions(account.id).format ?? defaultFormat(account.platform, mediaMetas.value)
}
function captionFor(account: Account) {
  return ensureOptions(account.id).captionOverride.trim() || caption.value
}

const previewEntries = computed(() => selectedAccounts.value.map(account => ({ platform: account.platform, username: account.username, avatarUrl: account.avatarUrl, format: formatFor(account), caption: captionFor(account) })))

/** The same rules the server applies (shared/channels/validate.ts), shown as friendly hints before submit. */
const issues = computed(() => selectedAccounts.value.flatMap(account => validateTarget(CHANNELS[account.platform], { format: formatFor(account), caption: captionFor(account), firstComment: ensureOptions(account.id).firstComment, tiktok: ensureOptions(account.id).tiktok }, mediaMetas.value)
  .map(issue => ({ ...issue, account }))))
const blocking = computed(() => issues.value.some(i => i.level === 'error'))
// Friendly hints (warnings) show while typing; errors only after the first attempt, so a newcomer
// opening an empty composer isn't greeted by red boxes.
const attempted = ref(false)
const visibleIssues = computed(() => issues.value.filter(i => i.level === 'warning' || attempted.value))
/** Issue params carry enum values (platform, format, media kinds); the message shows their labels. */
function issueText(issue: Issue) {
  const params = issue.params ?? {}
  const count = Number(params.min ?? params.max ?? 2)
  return t(issue.code, {
    ...params,
    ...(params.platform ? { platform: PLATFORM_META[params.platform as Platform].name } : {}),
    ...(params.format ? { format: formatLabel(params.platform as Platform, params.format as PostFormat) } : {}),
    ...(params.media ? { media: t(`channel.media.${params.media}`, count) } : {}),
    ...(params.kind ? { kind: t(`channel.kind.${params.kind}`) } : {})
  })
}
/** "Atur potongan" / "Potong video" on a media hint: opens the editor on that item, on the shape the platform keeps. */
function fixAction(issue: Issue & { account: Account }) {
  const index = Number(issue.field?.split('.')[1])
  const item = Number.isInteger(index) ? media.value[index] : undefined
  if (!item || item.status !== 'ready') return undefined
  if (issue.code === 'channel.imageWillBeCropped' && item.width && item.height) {
    const bounds = CHANNELS[issue.account.platform].media[formatFor(issue.account)]?.image?.aspect
    const aspect = suggestAspect(item.width / item.height, bounds)
    return [{ label: t('mediaEditor.fixCrop'), color: 'warning' as const, variant: 'solid' as const, size: 'xs' as const, onClick: () => uploader.value?.edit(item.key, aspect) }]
  }
  if (issue.code === 'channel.videoTooLong') {
    return [{ label: t('mediaEditor.fixTrim'), color: 'error' as const, variant: 'solid' as const, size: 'xs' as const, onClick: () => uploader.value?.edit(item.key) }]
  }
  return undefined
}

// A pasted marketplace link offers to become a tracked link (SCREENS principle 4).
const settledCaption = refDebounced(caption, 400)
const dismissedUrls = ref<string[]>([])
const rawUrls = computed(() => productLinks.findMarketplaceUrls(settledCaption.value).filter((url, i, all) => all.indexOf(url) === i && !dismissedUrls.value.includes(url)))
const convertingUrl = ref<string | null>(null)
async function makeProductLink(url: string, event: MouseEvent) {
  convertingUrl.value = url
  try {
    const { link } = await productLinks.create(url, { showInBio: true })
    const short = (link as LinkRow).shortUrl
    if (short) caption.value = caption.value.split(url).join(short)
    spark(event)
  } catch (caught) {
    // Already a product: use its short link instead of making a second copy.
    const existing = productLinks.duplicateOf(caught)
    if (existing?.shortUrl) {
      caption.value = caption.value.split(url).join(existing.shortUrl)
      spark(event)
      toast.add({ id: 'link-reused', title: t('composer.rawLink.reused'), icon: 'i-lucide-link-2', color: 'success' })
    } else if (!entitlements.handlePlanError(caught)) {
      toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
    }
  } finally {
    convertingUrl.value = null
  }
}

/** A product going out on Instagram that no Balas Otomatis rule sends yet; best effort, never in the way of the saved post. */
async function autoReplyHint(postId: string) {
  if (!auth.hasAbility('autoreply.manage')) return null
  const { hint } = await apiFetch<{ hint: { linkId: string, linkTitle: string | null } | null }>(`/api/app/posts/${postId}/auto-reply-hint`).catch(() => ({ hint: null }))
  return hint
}
async function offerAutoReply(postId: string) {
  const hint = await autoReplyHint(postId)
  if (!hint) return
  toast.add({
    title: t('composer.autoReplyHint'),
    description: hint.linkTitle ?? undefined,
    icon: 'i-lucide-message-circle-reply',
    duration: 10_000,
    actions: [{ label: t('composer.autoReplyAction'), to: localePath({ path: '/app/auto-reply/new', query: { template: 'mau', link: hint.linkId } }), color: 'primary' }]
  })
}

/** "Simpan sebagai ide": not ready to post yet; the first line becomes the idea, the rest its note. */
const savingIdea = ref(false)
async function saveAsIdea() {
  const [first = '', ...rest] = caption.value.trim().split('\n')
  savingIdea.value = true
  try {
    await apiFetch('/api/app/planner/ideas', {
      method: 'POST',
      body: {
        title: first.trim().slice(0, IDEA_TITLE_MAX),
        note: rest.join('\n').trim() || null,
        plannedOn: slot.value.date || null,
        pillar: pillar.value === 'none' ? null : pillar.value,
        mediaIds: media.value.filter(m => m.mediaId && m.status === 'ready').map(m => m.mediaId)
      }
    })
    toast.add({ title: t('composer.savedIdea'), color: 'success' })
    submitted.value = true
    draftStore.clear()
    allowNextLeave()
    await navigateTo(localePath('/app/calendar'))
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
  } finally {
    savingIdea.value = false
  }
}

const counters = computed(() => [...new Set(selectedAccounts.value.map(a => a.platform))].map(platform => ({ platform, count: countCaption(CHANNELS[platform], caption.value), max: CHANNELS[platform].maxChars })))
const counterTone = (c: { count: number, max: number }) => c.count > c.max ? 'text-error' : c.count >= c.max * 0.9 ? 'text-warning' : 'text-muted'

// Caption starters: dropped in at the cursor (or at the end when the box is not focused).
const TEMPLATE_KEYS = ['discount', 'review', 'unboxing'] as const
// "Template saya": the creator's own saved captions (PostTemplatesSheet).
const templatesOpen = ref(false)
// "Bantu tulis caption" (CaptionIdeasSheet).
const ideasOpen = ref(false)
function insertTemplate(key: typeof TEMPLATE_KEYS[number]) {
  const text = t(`composer.templates.${key}`)
  const el = captionField.value?.textareaRef
  if (el && document.activeElement === el) {
    const start = el.selectionStart
    const end = el.selectionEnd
    caption.value = `${caption.value.slice(0, start)}${text}${caption.value.slice(end)}`
    nextTick(() => {
      el.focus()
      el.setSelectionRange(start + text.length, start + text.length)
    })
    return
  }
  caption.value = caption.value.trimEnd() ? `${caption.value.trimEnd()}\n\n${text}` : text
}

const remaining = computed(() => entitlements.isUnlimited('scheduledPostsPerMonth') ? null : entitlements.remaining('scheduledPostsPerMonth'))
const whenLabel = computed(() => slotLabel(slot.value, tz.value, t, locale.value))

function formatOptions(account: Account) {
  return CHANNELS[account.platform].formats.map(value => ({ value, label: formatLabel(account.platform, value) }))
}

function toggle(id: string) {
  selected.value = selected.value.includes(id) ? selected.value.filter(x => x !== id) : [...selected.value, id]
}

const moreActions = computed(() => [
  [
    { label: t('composer.now'), icon: 'i-lucide-send', disabled: !selected.value.length, onSelect: () => submit('now') },
    ...(!editId && !fromIdea.value ? [{ label: t('composer.saveIdea'), icon: 'i-lucide-lightbulb', disabled: !caption.value.trim(), onSelect: saveAsIdea }] : [])
  ]
])

const success = reactive({ open: false, scheduledAt: '', caption: '', imageUrl: null as string | null, hintLinkId: null as string | null })

function resetComposer() {
  caption.value = ''
  media.value = []
  for (const key of Object.keys(options)) options[key] = emptyOptions()
  pillar.value = 'none'
  slot.value = suggestedSlot(tz.value)
  selected.value = activeAccounts.value.map(a => a.id)
  attempted.value = false
  dismissedUrls.value = []
  loadedFingerprint.value = fingerprint.value
  submitted.value = false
  if (import.meta.client) window.scrollTo({ top: 0 })
}

function onSuccessChoice(choice: SuccessChoice) {
  if (choice === 'again') return resetComposer()
  allowNextLeave()
  if (choice === 'calendar') return void navigateTo(localePath('/app/calendar'))
  void navigateTo(localePath({ path: '/app/auto-reply/new', query: success.hintLinkId ? { template: 'mau', link: success.hintLinkId } : { template: 'mau' } }))
}
function onSuccessDismiss() {
  allowNextLeave()
  void navigateTo(localePath({ path: '/app/posts', query: { tab: 'scheduled' } }))
}

/** `leaving`: a draft saved from the leave dialog; the navigation already under way goes on instead of opening Postingan. */
async function submit(mode: 'schedule' | 'now' | 'draft', { leaving = false } = {}): Promise<boolean> {
  serverIssues.value = []
  if (mode !== 'draft') attempted.value = true
  if (mode !== 'draft') {
    if (mediaBusy.value) return warn('composer.mediaPending')
    if (blocking.value || mediaFailed.value) return warnFix()
  }
  const scheduledAt = toZonedIso(slot.value.date, slot.value.time, tz.value)
  if (mode === 'schedule' && new Date(scheduledAt).getTime() < Date.now()) return warn('composer.pastTime')
  const wasFirst = !auth.profile.value?.onboarding.postScheduled
  const when = whenLabel.value
  const firstMedia = media.value[0]
  submitting.value = mode
  try {
    const body = {
      caption: caption.value,
      mediaIds: media.value.filter(m => m.mediaId && m.status !== 'failed').map(m => m.mediaId),
      targets: selectedAccounts.value.map(account => ({
        socialAccountId: account.id,
        format: ensureOptions(account.id).format ?? undefined,
        captionOverride: ensureOptions(account.id).captionOverride || null,
        firstComment: ensureOptions(account.id).firstComment || undefined,
        altText: ensureOptions(account.id).altText || undefined,
        tiktok: account.platform === 'tiktok' ? ensureOptions(account.id).tiktok : undefined
      })),
      mode,
      scheduledAt: mode === 'now' ? undefined : scheduledAt,
      pillar: pillar.value === 'none' ? null : pillar.value,
      ideaId: fromIdea.value?.id
    }
    const saved = editId
      ? await apiFetch<{ postId: string }>(`/api/app/posts/${editId}`, { method: 'PATCH', body })
      : await apiFetch<{ postId: string }>('/api/app/posts', { method: 'POST', body })
    submitted.value = true
    draftStore.clear()
    haptic('success')
    if (mode !== 'draft' && scheduleButton.value?.$el) spark(scheduleButton.value.$el)
    void entitlements.load(true)
    void auth.fetchProfile()

    if (mode === 'draft') {
      toast.add({ title: t('composer.savedDraft'), color: 'success' })
      if (leaving) return true
    } else if (mode === 'now') {
      // The first post sent straight away is the same first-post moment, told as a launch.
      if (!(wasFirst && moments.celebrate('firstPostScheduled', { as: 'firstPostNow' }))) toast.add({ title: t('composer.postingNow'), color: 'success' })
      void offerAutoReply(saved.postId)
    } else if (wasFirst && moments.celebrate('firstPostScheduled', { params: { when } })) {
      // The first scheduled post is a moment: the moment toast and a sheet that says what happens next.
      const hint = await autoReplyHint(saved.postId)
      Object.assign(success, { scheduledAt, caption: caption.value, imageUrl: firstMedia ? (firstMedia.kind === 'image' ? firstMedia.previewUrl : firstMedia.posterUrl ?? null) : null, hintLinkId: hint?.linkId ?? null, open: true })
      return true
    } else {
      toast.add({ title: t('composer.scheduledAt', { when }), color: 'success', actions: [{ label: t('composer.seeCalendar'), to: localePath('/app/calendar'), color: 'neutral', variant: 'outline' }] })
      void offerAutoReply(saved.postId)
    }
    allowNextLeave()
    await navigateTo(localePath({ path: '/app/posts', query: { tab: mode === 'draft' ? 'draft' : 'scheduled' } }))
    return true
  } catch (caught) {
    if (entitlements.handlePlanError(caught)) return false
    const data = (caught as { data?: { data?: { issues?: (Issue & { socialAccountId?: string })[] } } }).data?.data
    if (data?.issues) serverIssues.value = data.issues
    toast.add({ title: extractErrorMessage(caught, t('authError.generic')), color: 'error' })
    return false
  } finally {
    submitting.value = null
  }
}
/** One composer toast at a time: a second press updates (and pulses) the same toast instead of stacking another. */
function warn(key: string) {
  toast.add({ id: 'composer-warn', title: t(key), color: 'warning' })
  return false
}

// The composer is three short steps (who and what, the words, when) so a newcomer never faces every field at once.
const step = ref(0)
const stepItems = computed(() => [
  { title: t('composer.steps.media'), description: t('composer.steps.mediaHint'), icon: 'i-lucide-image' },
  { title: t('composer.steps.caption'), description: t('composer.steps.captionHint'), icon: 'i-lucide-pen-line' },
  { title: t('composer.steps.when'), description: t('composer.steps.whenHint'), icon: 'i-lucide-calendar-clock' }
])
function goStep(target: number) {
  step.value = Math.min(Math.max(target, 0), stepItems.value.length - 1)
  if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
}
function next() {
  if (step.value === 0 && !selected.value.length) return warn('composer.steps.needAccount')
  if (step.value === 1 && !caption.value.trim() && !media.value.length) return warn('composer.steps.needContent')
  goStep(step.value + 1)
}

const issueList = useTemplateRef<HTMLElement>('issueList')
/** Names the first problem in the toast itself and brings the list of problems into view, above the action bar. */
function warnFix() {
  const errors = issues.value.filter(i => i.level === 'error')
  const first = errors[0]
  const title = first ? issueText(first) : t('composer.mediaFailedFix')
  const more = errors.length - 1 + (first && mediaFailed.value ? 1 : 0)
  toast.add({
    id: 'composer-warn',
    title,
    description: more > 0 ? t('composer.fixMore', { count: more }, more) : undefined,
    color: 'warning',
    icon: 'i-lucide-circle-alert'
  })
  step.value = first ? 2 : 0
  void nextTick(() => {
    const target = first ? issueList.value : (uploader.value as { $el?: HTMLElement } | null)?.$el
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target?.classList.remove('animate-shake')
    void target?.offsetWidth
    target?.classList.add('animate-shake')
  })
  return false
}
</script>

<template>
  <div class="w-full max-w-5xl mx-auto pb-16 lg:pb-0">
    <CommandBar :title="editId ? t('composer.editTitle') : t('composer.title')" />

    <div
      v-if="loading"
      class="grid lg:grid-cols-[1fr_22rem] gap-6"
    >
      <USkeleton class="h-96 w-full" />
      <USkeleton class="h-64 w-full hidden lg:block" />
    </div>

    <UCard
      v-else-if="!accounts.length"
      class="text-center"
    >
      <UIcon
        name="i-lucide-at-sign"
        class="size-8 text-muted mx-auto"
      />
      <p class="mt-3 text-default">
        {{ t('composer.noAccounts') }}
      </p>
      <UButton
        :label="t('composer.connect')"
        class="mt-4"
        @click="goAddAccount"
      />
    </UCard>

    <div
      v-else
      class="grid lg:grid-cols-[1fr_22rem] gap-6 items-start"
    >
      <div class="space-y-5 min-w-0">
        <UAlert
          v-if="fromIdea"
          color="info"
          variant="subtle"
          icon="i-lucide-lightbulb"
          :title="t('composer.fromIdea', { title: fromIdea.title })"
          :description="fromIdea.note ?? undefined"
          class="whitespace-pre-line"
        />
        <UAlert
          v-if="pendingDraft"
          color="primary"
          variant="subtle"
          icon="i-lucide-notebook-pen"
          :title="t('composer.resume.title')"
          :actions="[{ label: t('composer.resume.yes'), color: 'primary', variant: 'solid', size: 'xs', onClick: restoreDraft }, { label: t('composer.resume.no'), color: 'neutral', variant: 'outline', size: 'xs', onClick: discardDraft }]"
        />
        <UStepper
          v-model="step"
          :items="stepItems"
          :linear="false"
          size="sm"
          class="w-full"
          :ui="{ title: 'text-xs sm:text-sm', description: 'hidden sm:block' }"
        />

        <div
          v-show="step === 0"
          class="space-y-5"
        >
          <UCard>
            <div>
              <p class="text-sm font-medium mb-2">
                {{ t('composer.accounts') }}
              </p>
              <div class="flex flex-wrap gap-2">
                <template
                  v-for="account in accounts"
                  :key="account.id"
                >
                  <button
                    v-if="account.status === 'active'"
                    type="button"
                    class="flex items-center gap-2 rounded-full px-3 py-1.5 text-sm transition-colors"
                    :class="selected.includes(account.id) ? 'bg-inverted text-inverted' : 'bg-elevated text-muted hover:text-highlighted'"
                    :aria-pressed="selected.includes(account.id)"
                    @click="toggle(account.id)"
                  >
                    <PlatformIcon
                      :platform="account.platform"
                      class="size-4"
                    />
                    <span class="max-w-36 truncate">{{ account.username || PLATFORM_META[account.platform].name }}</span>
                    <UIcon
                      v-if="selected.includes(account.id)"
                      name="i-lucide-check"
                      class="size-4 text-primary"
                    />
                  </button>
                  <div
                    v-else
                    class="flex items-center gap-2 rounded-full bg-elevated pl-3 pr-1.5 py-1 text-sm text-muted"
                  >
                    <PlatformIcon
                      :platform="account.platform"
                      class="size-4 opacity-60 grayscale"
                    />
                    <span class="max-w-36 truncate opacity-70">{{ account.username || PLATFORM_META[account.platform].name }}</span>
                    <UButton
                      size="xs"
                      color="warning"
                      variant="solid"
                      class="rounded-full"
                      :label="t('composer.reconnect')"
                      @click="goAddAccount"
                    />
                  </div>
                </template>
                <button
                  v-if="canManageAccounts"
                  type="button"
                  class="flex items-center gap-1.5 rounded-full bg-(--app-tint) px-3 py-1.5 text-sm text-muted motion-safe:transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                  @click="goAddAccount"
                >
                  <UIcon
                    name="i-lucide-plus"
                    class="size-4"
                  />
                  {{ t('composer.addAccount') }}
                </button>
              </div>
            </div>
          </UCard>

          <MediaUploader
            ref="uploader"
            v-model="media"
            :max="10"
            card
            paste
            :title="t('composer.media')"
          />
        </div>

        <UCard v-show="step === 1">
          <div>
            <UFormField :label="t('composer.caption')">
              <UTextarea
                ref="captionField"
                v-model="caption"
                :rows="6"
                autoresize
                :placeholder="t('composer.captionPlaceholder')"
                class="w-full"
              />
              <div class="flex flex-wrap items-center gap-1.5 mt-2">
                <UButton
                  size="xs"
                  color="primary"
                  variant="solid"
                  icon="i-lucide-sparkles"
                  :label="t('captionIdeas.open')"
                  @click="ideasOpen = true"
                />
                <UButton
                  size="xs"
                  color="primary"
                  variant="soft"
                  icon="i-lucide-bookmark"
                  :label="t('postTemplates.open')"
                  @click="templatesOpen = true"
                />
                <UButton
                  v-for="key in TEMPLATE_KEYS"
                  :key="key"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  :label="t(`composer.templateLabel.${key}`)"
                  @click="insertTemplate(key)"
                />
              </div>
              <div class="flex flex-wrap items-center gap-3 mt-2 text-xs">
                <UButton
                  size="xs"
                  variant="soft"
                  icon="i-lucide-link"
                  :label="t('links.insert')"
                  @click="linkPickerOpen = true"
                />
                <span
                  v-for="c in counters"
                  :key="c.platform"
                  class="flex items-center gap-1.5 tabular-nums"
                  :class="counterTone(c)"
                >
                  <ProgressRing
                    :value="(c.count / c.max) * 100"
                    :size="16"
                    :label="`${c.count}/${c.max}`"
                  />
                  <PlatformIcon
                    :platform="c.platform"
                    class="size-3.5"
                  />
                  {{ c.count }}/{{ c.max }}
                </span>
              </div>
              <TransitionGroup
                name="list"
                tag="ul"
                class="mt-2 space-y-2 empty:hidden"
              >
                <li
                  v-for="url in rawUrls"
                  :key="url"
                  class="flex flex-wrap items-center gap-2 rounded-md bg-elevated px-3 py-2 text-sm"
                >
                  <UIcon
                    name="i-lucide-link-2"
                    class="size-4 text-primary shrink-0"
                  />
                  <span class="min-w-0 flex-1">
                    {{ t('composer.rawLink.ask') }}
                    <span class="block text-xs text-muted truncate">{{ url }}</span>
                  </span>
                  <UButton
                    size="xs"
                    :loading="convertingUrl === url"
                    :label="t('composer.rawLink.make')"
                    @click="makeProductLink(url, $event)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :label="t('composer.rawLink.keep')"
                    @click="dismissedUrls.push(url)"
                  />
                </li>
              </TransitionGroup>
              <HashtagPanel
                v-model="caption"
                :platforms="selectedPlatforms"
                :attempted="attempted"
                class="mt-3"
                @threads-version="applyThreadsVersion"
              />
            </UFormField>
          </div>
        </UCard>

        <div
          v-show="step === 2"
          class="space-y-5"
        >
          <!-- TikTok asks every post for these choices, so they sit in plain sight, not under Opsi lanjutan. -->
          <ComposerTikTok
            v-for="account in tiktokAccounts"
            :key="`tiktok-${account.id}`"
            v-model="ensureOptions(account.id).tiktok"
            :account-id="account.id"
            :username="account.username"
            :has-video="media.some(m => m.kind === 'video')"
            :video-seconds="videoSeconds"
            :attempted="attempted"
          />

          <ul
            v-if="visibleIssues.length"
            ref="issueList"
            class="space-y-2 scroll-mb-28"
          >
            <li
              v-for="(issue, index) in visibleIssues"
              :key="`c${index}`"
            >
              <UAlert
                :color="issue.level === 'error' ? 'error' : 'warning'"
                variant="subtle"
                :icon="PLATFORM_META[issue.account.platform].icon"
                :ui="{ icon: brandIconClass(issue.account.platform) }"
                :title="issueText(issue)"
                :actions="fixAction(issue)"
              />
            </li>
          </ul>

          <UCard>
            <p class="text-sm font-medium mb-3">
              {{ t('composer.when') }}
            </p>
            <ComposeWhen
              v-model="slot"
              :tz="tz"
            />
            <p
              v-if="remaining !== null"
              class="text-xs text-muted mt-2"
            >
              {{ t('composer.remaining', { count: remaining }) }}
            </p>
          </UCard>

          <UCard>
            <UCollapsible :unmount-on-hide="false">
              <UButton
                color="neutral"
                variant="ghost"
                block
                class="justify-between px-0"
                :label="t('composer.advanced')"
                trailing-icon="i-lucide-chevron-down"
              />
              <template #content>
                <div class="space-y-6 pt-4">
                  <UFormField
                    :label="t('planner.pillarLabel')"
                    :description="t('planner.pillarHint')"
                  >
                    <USelect
                      v-model="pillar"
                      :items="pillarItems"
                      class="w-full sm:w-56"
                    />
                  </UFormField>
                  <div
                    v-for="account in selectedAccounts"
                    :key="account.id"
                    class="space-y-3"
                  >
                    <p class="text-sm font-semibold flex items-center gap-2">
                      <PlatformIcon :platform="account.platform" />
                      {{ account.username || PLATFORM_META[account.platform].name }}
                    </p>
                    <UFormField :label="t('composer.format', { platform: PLATFORM_META[account.platform].name })">
                      <USelect
                        :model-value="formatFor(account)"
                        :items="formatOptions(account)"
                        class="w-full sm:w-56"
                        @update:model-value="(value: PostFormat) => ensureOptions(account.id).format = value"
                      />
                    </UFormField>
                    <UFormField
                      :label="t('composer.perPlatform', { platform: PLATFORM_META[account.platform].name })"
                      :description="t('composer.perPlatformHint')"
                    >
                      <UTextarea
                        v-model="ensureOptions(account.id).captionOverride"
                        :rows="2"
                        autoresize
                        class="w-full"
                      />
                    </UFormField>
                    <UFormField
                      v-if="CHANNELS[account.platform].supportsFirstComment"
                      :label="t('composer.firstComment')"
                    >
                      <UInput
                        v-model="ensureOptions(account.id).firstComment"
                        class="w-full"
                      />
                    </UFormField>
                    <UFormField
                      v-if="media.some(m => m.kind === 'image')"
                      :label="t('composer.altText')"
                    >
                      <UInput
                        v-model="ensureOptions(account.id).altText"
                        class="w-full"
                      />
                    </UFormField>
                  </div>
                </div>
              </template>
            </UCollapsible>
          </UCard>

          <UCard
            v-if="selectedAccounts.length"
            class="lg:hidden"
          >
            <p class="text-sm font-medium mb-3">
              {{ t('composer.preview') }}
            </p>
            <ComposerPreview
              :entries="previewEntries"
              :media="media"
            />
          </UCard>
        </div>

        <StickyActionBar
          v-if="step < 2"
          class="lg:bottom-4"
        >
          <template #leading>
            <span class="text-xs text-muted sm:text-sm">{{ t('composer.steps.progress', { step: step + 1, total: stepItems.length }) }}</span>
          </template>
          <UButton
            v-if="step > 0"
            color="neutral"
            variant="outline"
            icon="i-lucide-arrow-left"
            :aria-label="t('composer.steps.back')"
            @click="goStep(step - 1)"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-file-pen-line"
            :loading="submitting === 'draft'"
            :disabled="Boolean(submitting)"
            :aria-label="t('composer.draft')"
            @click="submit('draft')"
          >
            <span class="sm:hidden">{{ t('composer.draftShort') }}</span>
            <span class="hidden sm:inline">{{ t('composer.draft') }}</span>
          </UButton>
          <UButton
            trailing-icon="i-lucide-arrow-right"
            :label="t('composer.steps.next')"
            @click="next"
          />
        </StickyActionBar>
        <StickyActionBar
          v-else
          class="lg:bottom-4"
        >
          <template #leading>
            <!-- The time is the decision this bar confirms: on a phone it wraps to two short lines instead of "Nanti mala…". -->
            <span
              v-if="whenLabel"
              class="flex min-w-0 items-center gap-1.5"
            >
              <UIcon
                name="i-lucide-clock"
                class="hidden size-4 shrink-0 sm:block"
              />
              <span class="line-clamp-2 text-xs leading-tight sm:truncate sm:text-sm sm:leading-normal">{{ whenLabel }}</span>
            </span>
          </template>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-arrow-left"
            :aria-label="t('composer.steps.back')"
            @click="goStep(1)"
          />
          <UDropdownMenu
            :items="moreActions"
            :content="{ align: 'end', side: 'top' }"
          >
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-ellipsis"
              :loading="submitting === 'now' || savingIdea"
              :disabled="submitting === 'schedule' || submitting === 'draft'"
              :aria-label="t('common.more')"
            />
          </UDropdownMenu>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-file-pen-line"
            :loading="submitting === 'draft'"
            :disabled="Boolean(submitting) && submitting !== 'draft'"
            :aria-label="t('composer.draft')"
            @click="submit('draft')"
          >
            <span class="sm:hidden">{{ t('composer.draftShort') }}</span>
            <span class="hidden sm:inline">{{ t('composer.draft') }}</span>
          </UButton>
          <SaveButton
            ref="scheduleButton"
            v-spark.manual
            icon="i-lucide-calendar-check"
            :label="t('composer.schedule')"
            :busy-label="t('busy.scheduling')"
            :loading="submitting === 'schedule'"
            :disabled="!selected.length || Boolean(submitting)"
            @click="submit('schedule')"
          />
        </StickyActionBar>
      </div>

      <div
        v-if="selectedAccounts.length"
        class="hidden lg:block lg:sticky lg:top-4"
      >
        <UCard>
          <p class="text-sm font-medium mb-3">
            {{ t('composer.preview') }}
          </p>
          <ComposerPreview
            :entries="previewEntries"
            :media="media"
          />
        </UCard>
      </div>
    </div>
    <PostTemplatesSheet
      v-model:open="templatesOpen"
      v-model:caption="caption"
    />
    <CaptionIdeasSheet
      v-model:open="ideasOpen"
      v-model:caption="caption"
      :platform="selectedPlatforms[0] ?? null"
    />
    <ProductLinkPicker
      v-model:open="linkPickerOpen"
      @pick="insertLink"
    />
    <ComposeSuccessSheet
      v-model:open="success.open"
      :scheduled-at="success.scheduledAt"
      :tz="tz"
      :caption="success.caption"
      :image-url="success.imageUrl"
      :can-auto-reply="auth.hasAbility('autoreply.manage')"
      @choose="onSuccessChoice"
      @dismiss="onSuccessDismiss"
    />
  </div>
</template>
