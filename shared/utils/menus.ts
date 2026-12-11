import type { PermissionKey } from './permissions'
import type { FeatureKey } from './plans'
import type { WorkspaceAbility } from './workspace-abilities'

export interface MenuNode {
  slug: string
  label: string
  path?: string
  icon?: string
  permissionKey?: PermissionKey
  children?: MenuNode[]
}

/** Default /admin sidebar (docs/blueprint/04 §1.3). Seeded into `menus`; the DB is the source of truth afterwards. */
export const MENU_TREE: MenuNode[] = [
  { slug: 'business', label: 'Bisnis', children: [
    { slug: 'workspaces', label: 'Ruang kerja', path: '/admin/workspaces', icon: 'i-lucide-briefcase', permissionKey: 'workspaces.read' },
    { slug: 'subscriptions', label: 'Langganan', path: '/admin/subscriptions', icon: 'i-lucide-repeat', permissionKey: 'subscriptions.read' },
    { slug: 'plans', label: 'Paket', path: '/admin/plans', icon: 'i-lucide-layers', permissionKey: 'plans.read' },
    { slug: 'payments', label: 'Pembayaran', path: '/admin/payments', icon: 'i-lucide-wallet', permissionKey: 'payments.read' },
    { slug: 'payment-gateways', label: 'Payment gateway', path: '/admin/payment-gateways', icon: 'i-lucide-plug', permissionKey: 'payments.write' },
    { slug: 'webhook-events', label: 'Payment callback', path: '/admin/webhook-events', icon: 'i-lucide-webhook', permissionKey: 'payments.read' }
  ] },
  { slug: 'operations', label: 'Operasional', children: [
    { slug: 'publish-failures', label: 'Postingan gagal', path: '/admin/publish-failures', icon: 'i-lucide-triangle-alert', permissionKey: 'publishing.read' },
    { slug: 'social-accounts', label: 'Kesehatan akun sosial', path: '/admin/social-accounts', icon: 'i-lucide-heart-pulse', permissionKey: 'channels.read' },
    { slug: 'social-connections', label: 'Pelacakan koneksi', path: '/admin/social-connections', icon: 'i-lucide-cable', permissionKey: 'channels.read' },
    { slug: 'links', label: 'Moderasi link & Etalase', path: '/admin/links', icon: 'i-lucide-shield-alert', permissionKey: 'links.read' },
    { slug: 'meta-webhooks', label: 'Meta webhook', path: '/admin/meta-webhooks', icon: 'i-lucide-radio', permissionKey: 'channels.read' }
  ] },
  { slug: 'content', label: 'Konten', children: [
    { slug: 'pages', label: 'Halaman', path: '/admin/pages', icon: 'i-lucide-file-text', permissionKey: 'pages.read' },
    { slug: 'faq', label: 'FAQ', path: '/admin/faq', icon: 'i-lucide-circle-help', permissionKey: 'faq.read' },
    { slug: 'messages', label: 'Pesan masuk', path: '/admin/messages', icon: 'i-lucide-inbox', permissionKey: 'messages.read' },
    { slug: 'email-templates', label: 'Templat email', path: '/admin/email-templates', icon: 'i-lucide-mail', permissionKey: 'email-templates.read' },
    { slug: 'notification-templates', label: 'Templat notifikasi', path: '/admin/notification-templates', icon: 'i-lucide-bell', permissionKey: 'notification-templates.read' },
    { slug: 'hashtags', label: 'Daftar tagar', path: '/admin/hashtags', icon: 'i-lucide-hash', permissionKey: 'hashtags.read' },
    { slug: 'moments', label: 'Momen belanja', path: '/admin/moments', icon: 'i-lucide-calendar-heart', permissionKey: 'moments.read' },
    { slug: 'blog-group', label: 'Blog', icon: 'i-lucide-newspaper', children: [
      { slug: 'blog', label: 'Artikel', path: '/admin/blog', icon: 'i-lucide-file-pen-line', permissionKey: 'blog.read' },
      { slug: 'blog-categories', label: 'Kategori', path: '/admin/blog/categories', icon: 'i-lucide-folder', permissionKey: 'blog.read' },
      { slug: 'blog-tags', label: 'Tag', path: '/admin/blog/tags', icon: 'i-lucide-tags', permissionKey: 'blog.read' }
    ] }
  ] },
  { slug: 'access', label: 'Akses', children: [
    { slug: 'users-group', label: 'Pengguna', icon: 'i-lucide-users', children: [
      { slug: 'staff', label: 'Staf', path: '/admin/staff', icon: 'i-lucide-user-cog', permissionKey: 'staff.read' },
      { slug: 'users', label: 'Pengguna kreator', path: '/admin/users', icon: 'i-lucide-user', permissionKey: 'workspaces.read' }
    ] },
    { slug: 'roles', label: 'Peran', path: '/admin/roles', icon: 'i-lucide-key-round', permissionKey: 'roles.read' },
    { slug: 'permissions', label: 'Hak akses', path: '/admin/permissions', icon: 'i-lucide-lock', permissionKey: 'permissions.read' },
    { slug: 'menus', label: 'Menu', path: '/admin/menus', icon: 'i-lucide-menu', permissionKey: 'menus.read' }
  ] },
  { slug: 'system', label: 'Sistem', children: [
    { slug: 'settings', label: 'Pengaturan', path: '/admin/settings', icon: 'i-lucide-settings', permissionKey: 'settings.read' },
    { slug: 'integrations', label: 'Integrasi', path: '/admin/integrations', icon: 'i-lucide-key-round', permissionKey: 'settings.read' },
    { slug: 'audit-logs', label: 'Log aktivitas', path: '/admin/audit-logs', icon: 'i-lucide-scroll-text', permissionKey: 'settings.read' },
    { slug: 'jobs', label: 'Antrean pekerjaan', path: '/admin/system/jobs', icon: 'i-lucide-list-checks', permissionKey: 'settings.read' },
    { slug: 'cron', label: 'Cron job', path: '/admin/system/cron', icon: 'i-lucide-alarm-clock', permissionKey: 'settings.read' },
    { slug: 'logs', label: 'Log error', path: '/admin/system/logs', icon: 'i-lucide-bug', permissionKey: 'logs.read' },
    { slug: 'api-keys', label: 'Kunci API', path: '/admin/api-keys', icon: 'i-lucide-key-square', permissionKey: 'api-keys.read' }
  ] }
]

export interface FlatMenuRow {
  id: string
  parentId: string | null
  slug: string
  label: string
  path: string | null
  icon: string | null
  permissionKey: string | null
  order: number
}

export function menuId(slug: string): string {
  return `menu-${slug}`
}

export function flattenMenuTree(nodes: MenuNode[] = MENU_TREE, parentId: string | null = null): FlatMenuRow[] {
  return nodes.flatMap((node, index) => [
    {
      id: menuId(node.slug),
      parentId,
      slug: node.slug,
      label: node.label,
      path: node.path ?? null,
      icon: node.icon ?? null,
      permissionKey: node.permissionKey ?? null,
      order: index
    },
    ...flattenMenuTree(node.children ?? [], menuId(node.slug))
  ])
}

export interface CreatorNavItem {
  key: string
  labelKey: string
  to: string
  icon: string
  ability?: WorkspaceAbility
  feature?: FeatureKey
  /** Shown in the phone bottom nav (max 4 + "Lainnya"). */
  bottomNav?: boolean
  /** The raised centre button of the phone bottom nav. */
  bottomNavCenter?: boolean
  /** The rail group (a dropdown in the sidebar) this page sits in: a CREATOR_NAV_GROUPS key. */
  group?: CreatorNavGroupKey
}

export type CreatorNavGroupKey = 'posts' | 'autoReply' | 'workspace'

export interface CreatorNavGroup {
  key: CreatorNavGroupKey
  labelKey: string
  icon: string
  /** Where the group's own entry goes on the phone (bottom nav, "Lainnya"): its first page. */
  to: string
  bottomNav?: boolean
}

/** The sidebar dropdowns. Pages inside a group used to be tabs on top of the page; the sidebar lists them instead. */
export const CREATOR_NAV_GROUPS: CreatorNavGroup[] = [
  { key: 'posts', labelKey: 'nav.postsHub', icon: 'i-lucide-calendar-days', to: '/app/calendar', bottomNav: true },
  { key: 'autoReply', labelKey: 'nav.autoReply', icon: 'i-lucide-message-circle-reply', to: '/app/auto-reply' },
  { key: 'workspace', labelKey: 'nav.groupWorkspace', icon: 'i-lucide-settings', to: '/app/settings' }
]

/**
 * Code-defined creator rail (docs/blueprint/13 §5), in rail order. A group is drawn once, where its first page is:
 * Beranda · Postingan ▾ (Kalender, Board, Semua postingan, Galeri Media, Template) · Link Produk · Etalase ·
 * Balas Otomatis ▾ (Aturan, Aktivitas) · Statistik · Pengaturan ▾ (Akun Sosial, Tim, Paket, Umum, Log aktivitas, API & MCP).
 * Plan-gated pages stay listed with a lock; the page explains the upgrade (docs/blueprint/04 §2.2).
 * Phone bottom nav: Beranda · Postingan · [Buat] · Link Produk · Lainnya.
 */
export const CREATOR_NAV: CreatorNavItem[] = [
  { key: 'home', labelKey: 'nav.home', to: '/app', icon: 'i-lucide-house', bottomNav: true },
  { key: 'compose', labelKey: 'nav.compose', to: '/app/compose', icon: 'i-lucide-square-pen', ability: 'posts.write', bottomNavCenter: true },
  { key: 'calendar', labelKey: 'nav.hubCalendar', to: '/app/calendar', icon: 'i-lucide-calendar-days', ability: 'posts.read', group: 'posts' },
  { key: 'ideas', labelKey: 'nav.ideas', to: '/app/ideas', icon: 'i-lucide-kanban', ability: 'posts.read', group: 'posts' },
  { key: 'posts', labelKey: 'nav.hubList', to: '/app/posts', icon: 'i-lucide-list', ability: 'posts.read', group: 'posts' },
  { key: 'media', labelKey: 'nav.media', to: '/app/media', icon: 'i-lucide-images', ability: 'posts.read', group: 'posts' },
  { key: 'templates', labelKey: 'nav.templates', to: '/app/templates', icon: 'i-lucide-bookmark', ability: 'posts.read', group: 'posts' },
  { key: 'links', labelKey: 'nav.links', to: '/app/links', icon: 'i-lucide-link', ability: 'links.manage', bottomNav: true },
  { key: 'bio', labelKey: 'nav.bio', to: '/app/bio', icon: 'i-lucide-store', ability: 'bio.manage' },
  { key: 'autoReply', labelKey: 'nav.autoReplyRules', to: '/app/auto-reply', icon: 'i-lucide-message-circle-reply', ability: 'autoreply.manage', group: 'autoReply' },
  { key: 'autoReplyActivity', labelKey: 'nav.autoReplyActivity', to: '/app/auto-reply/activity', icon: 'i-lucide-history', ability: 'autoreply.manage', group: 'autoReply' },
  { key: 'analytics', labelKey: 'nav.analytics', to: '/app/analytics', icon: 'i-lucide-chart-column', ability: 'analytics.read' },
  { key: 'accounts', labelKey: 'nav.accounts', to: '/app/accounts', icon: 'i-lucide-at-sign', ability: 'accounts.manage', group: 'workspace' },
  { key: 'team', labelKey: 'nav.team', to: '/app/team', icon: 'i-lucide-users', ability: 'team.manage', feature: 'teamAccess', group: 'workspace' },
  { key: 'billing', labelKey: 'nav.billing', to: '/app/billing', icon: 'i-lucide-credit-card', ability: 'billing.manage', group: 'workspace' },
  { key: 'settings', labelKey: 'nav.settingsGeneral', to: '/app/settings', icon: 'i-lucide-sliders-horizontal', ability: 'settings.manage', group: 'workspace' },
  { key: 'activity', labelKey: 'nav.activity', to: '/app/activity', icon: 'i-lucide-scroll-text', ability: 'activity.read', feature: 'activityLog', group: 'workspace' },
  { key: 'developer', labelKey: 'nav.developer', to: '/app/developer', icon: 'i-lucide-plug-zap', ability: 'api.manage', feature: 'apiAccess', group: 'workspace' }
]

/**
 * The page a path belongs to: the entry with the longest matching address, so /app/auto-reply/activity lights
 * "Aktivitas" and /app/auto-reply/new lights "Aturan".
 */
export function creatorNavMatch(path: string, prefix: (to: string) => string = to => to): CreatorNavItem | null {
  let best: CreatorNavItem | null = null
  for (const item of CREATOR_NAV) {
    const to = prefix(item.to)
    const hit = item.to === '/app' ? path === to || path === `${to}/` : path === to || path.startsWith(`${to}/`)
    if (hit && (!best || to.length > prefix(best.to).length)) best = item
  }
  return best
}
