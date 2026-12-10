<script setup lang="ts">
import type { BlogCard } from './BlogPostCard.vue'

/** /blog, /blog/kategori/:slug and /blog/tag/:slug: one list with the category bar, server-rendered for crawlers. */
const props = defineProps<{ category?: string, tag?: string }>()
interface Listing {
  items: BlogCard[]
  category: { slug: string, name: string, description: string | null, metaTitle: string | null, metaDescription: string | null } | null
  tag: { slug: string, name: string } | null
  meta: { page: number, total: number, limit: number, pageCount: number }
}

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const siteUrl = useRuntimeConfig().public.siteUrl.replace(/\/+$/, '')
const page = computed(() => Math.max(1, Number(route.query.page) || 1))
const query = computed(() => ({ page: page.value, ...(props.category ? { category: props.category } : {}), ...(props.tag ? { tag: props.tag } : {}) }))
const [{ data, error }, { data: categories }, { data: site }] = await Promise.all([
  useFetch<Listing>('/api/public/blog/posts', { query }),
  useFetch<{ items: { slug: string, name: string }[] }>('/api/public/blog/categories', { key: 'blog-categories' }),
  useFetch<{ company: { name: string } }>('/api/public/site')
])
if (error.value) throw createError({ statusCode: 404, fatal: true })

const basePath = computed(() => props.category ? `/blog/kategori/${props.category}` : props.tag ? `/blog/tag/${props.tag}` : '/blog')
const companyName = computed(() => site.value?.company.name || 'Socialz.id')
const heading = computed(() => data.value?.category?.name ?? (data.value?.tag ? t('blog.tagTitle', { name: data.value.tag.name }) : t('blog.heading')))
const intro = computed(() => data.value?.category?.description || (props.category || props.tag ? '' : t('blog.description')))
const seoTitle = computed(() => {
  const base = data.value?.category?.metaTitle || (props.category || props.tag ? `${heading.value} · Blog ${companyName.value}` : `Blog ${companyName.value}: tips konten & jualan afiliasi`)
  return page.value > 1 ? `${base} · ${t('blog.pageN', { n: page.value })}` : base
})
usePageSeo({
  title: seoTitle,
  description: () => data.value?.category?.metaDescription || intro.value || t('blog.description'),
  // Tag pages with a single article add little for search; keep them out of the index but follow their links.
  robots: props.tag && (data.value?.meta.total ?? 0) < 2 ? 'noindex, follow' : undefined
})
// The articles are in Bahasa only: every language URL points search engines at the Bahasa list.
const canonical = computed(() => `${siteUrl}${basePath.value}${page.value > 1 ? `?page=${page.value}` : ''}`)
type HeadLink = { key: string, rel: 'canonical' | 'alternate' | 'prev' | 'next', href: string, type?: string, title?: string }
useHead(() => ({
  link: ([
    { key: 'i18n-can', rel: 'canonical', href: canonical.value },
    { key: 'blog-rss', rel: 'alternate', type: 'application/rss+xml', title: `Blog ${companyName.value}`, href: `${siteUrl}/blog/rss.xml` },
    ...(page.value > 1 ? [{ key: 'blog-prev', rel: 'prev', href: `${siteUrl}${basePath.value}${page.value > 2 ? `?page=${page.value - 1}` : ''}` }] : []),
    ...(data.value && page.value < data.value.meta.pageCount ? [{ key: 'blog-next', rel: 'next', href: `${siteUrl}${basePath.value}?page=${page.value + 1}` }] : [])
  ] as HeadLink[]) as never,
  script: [{
    key: 'blog-ld',
    type: 'application/ld+json',
    innerHTML: jsonLd({
      '@context': 'https://schema.org',
      '@type': props.category || props.tag ? 'CollectionPage' : 'Blog',
      'name': heading.value,
      'url': canonical.value,
      'inLanguage': 'id-ID',
      'publisher': { '@type': 'Organization', 'name': companyName.value, 'url': siteUrl },
      ...(props.category || props.tag
        ? { breadcrumb: breadcrumbLd([{ name: 'Blog', url: `${siteUrl}/blog` }, { name: heading.value, url: `${siteUrl}${basePath.value}` }]) }
        : { blogPost: (data.value?.items ?? []).map(p => ({ '@type': 'BlogPosting', 'headline': p.title, 'url': `${siteUrl}/blog/${p.slug}`, 'datePublished': p.publishedAt })) })
    })
  }]
}))

const featured = computed(() => (page.value === 1 && !props.category && !props.tag ? data.value?.items[0] : undefined))
const rest = computed(() => (featured.value ? data.value?.items.slice(1) : data.value?.items) ?? [])
const categoryLinks = computed(() => [{ slug: '', name: t('blog.all') }, ...(categories.value?.items ?? [])])
</script>

<template>
  <UContainer class="py-10 sm:py-16 space-y-8">
    <header class="max-w-3xl space-y-3">
      <p
        v-if="category || tag"
        class="text-sm font-semibold uppercase tracking-wide text-primary"
      >
        <NuxtLink
          :to="localePath('/blog')"
          class="hover:underline"
        >Blog</NuxtLink>
        <span class="text-dimmed"> / {{ category ? t('blog.categoryEyebrow') : t('blog.tagEyebrow') }}</span>
      </p>
      <h1 class="landing-display text-4xl sm:text-5xl text-highlighted">
        {{ heading }}
      </h1>
      <p
        v-if="intro"
        class="text-lg text-muted"
      >
        {{ intro }}
      </p>
    </header>

    <nav
      v-if="categoryLinks.length > 1 && !tag"
      class="-mx-4 px-4 flex gap-2 overflow-x-auto pb-1"
      :aria-label="t('blog.categoryEyebrow')"
    >
      <UButton
        v-for="c in categoryLinks"
        :key="c.slug"
        :to="localePath(c.slug ? `/blog/kategori/${c.slug}` : '/blog')"
        :color="(category ?? '') === c.slug ? 'primary' : 'neutral'"
        :variant="(category ?? '') === c.slug ? 'soft' : 'outline'"
        class="rounded-full shrink-0"
        :label="c.name"
      />
    </nav>

    <p
      v-if="!data?.items.length"
      class="py-16 text-center text-muted"
    >
      {{ t('blog.empty') }}
    </p>
    <template v-else>
      <BlogPostCard
        v-if="featured"
        :post="featured"
        featured
      />
      <div class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <BlogPostCard
          v-for="post in rest"
          :key="post.slug"
          :post="post"
        />
      </div>
    </template>

    <div
      v-if="data && data.meta.pageCount > 1"
      class="flex justify-center"
    >
      <UPagination
        :page="page"
        :total="data.meta.total"
        :items-per-page="data.meta.limit"
        :to="(p: number) => ({ path: localePath(basePath), query: p > 1 ? { page: p } : {} })"
      />
    </div>
    <p class="text-center">
      <a
        href="/blog/rss.xml"
        class="inline-flex items-center gap-1.5 text-sm text-muted hover:text-default"
      >
        <UIcon
          name="i-lucide-rss"
          class="size-4"
        />
        {{ t('blog.rss') }}
      </a>
    </p>
  </UContainer>
</template>
