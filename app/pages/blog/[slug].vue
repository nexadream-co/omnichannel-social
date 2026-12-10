<script setup lang="ts">
import type { BlogCard } from '~/components/BlogPostCard.vue'

interface Article {
  slug: string
  title: string
  excerpt: string
  html: string
  toc: { id: string, text: string, level: 2 | 3 }[]
  coverImageUrl: string | null
  coverImageAlt: string | null
  publishedAt: string
  updatedAt: string
  readingMinutes: number
  authorName: string | null
  category: { slug: string, name: string } | null
  tags: { slug: string, name: string }[]
  seo: { title: string, description: string, canonicalUrl: string | null, ogImageUrl: string | null, noindex: boolean, keywords: string[] }
  related: BlogCard[]
}

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const siteUrl = useRuntimeConfig().public.siteUrl.replace(/\/+$/, '')
const slug = computed(() => String(route.params.slug))
const [{ data: post, error }, { data: site }] = await Promise.all([
  useFetch<Article>(() => `/api/public/blog/posts/${slug.value}`),
  useFetch<{ company: { name: string } }>('/api/public/site')
])
if (error.value || !post.value) throw createError({ statusCode: 404, fatal: true })

const companyName = computed(() => site.value?.company.name || 'Socialz.id')
const url = computed(() => `${siteUrl}/blog/${slug.value}`)
const image = computed(() => post.value?.seo.ogImageUrl || `${siteUrl}/og-image.png`)
const updatedDiffers = computed(() => post.value && new Date(post.value.updatedAt).getTime() - new Date(post.value.publishedAt).getTime() > 86_400_000)

usePageSeo({ title: () => post.value?.seo.title, description: () => post.value?.seo.description, robots: post.value.seo.noindex ? 'noindex, follow' : undefined })
useSeoMeta({
  ogType: 'article',
  ogImage: image,
  ogImageAlt: () => post.value?.coverImageAlt || post.value?.title,
  twitterImage: image,
  articlePublishedTime: () => post.value?.publishedAt,
  articleModifiedTime: () => post.value?.updatedAt,
  articleSection: () => post.value?.category?.name,
  articleTag: () => post.value?.tags.map(tag => tag.name),
  articleAuthor: () => (post.value?.authorName ? [post.value.authorName] : undefined)
})
useHead(() => ({
  meta: post.value?.seo.keywords.length ? [{ key: 'keywords', name: 'keywords', content: post.value.seo.keywords.join(', ') }] : [],
  link: [
    // Bahasa only: every language URL of an article names the Bahasa one (or the writer's own canonical) as canonical.
    { key: 'i18n-can', rel: 'canonical', href: post.value?.seo.canonicalUrl || url.value },
    { key: 'blog-rss', rel: 'alternate', type: 'application/rss+xml', title: `Blog ${companyName.value}`, href: `${siteUrl}/blog/rss.xml` }
  ],
  script: [{
    key: 'blog-ld',
    type: 'application/ld+json',
    innerHTML: jsonLd({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BlogPosting',
          'headline': post.value?.title,
          'description': post.value?.seo.description,
          'image': post.value?.coverImageUrl ? [post.value.coverImageUrl] : [image.value],
          'datePublished': post.value?.publishedAt,
          'dateModified': post.value?.updatedAt,
          'inLanguage': 'id-ID',
          'mainEntityOfPage': { '@type': 'WebPage', '@id': url.value },
          'url': url.value,
          'timeRequired': `PT${post.value?.readingMinutes ?? 1}M`,
          'articleSection': post.value?.category?.name,
          'keywords': post.value?.seo.keywords.join(', ') || undefined,
          'author': post.value?.authorName ? { '@type': 'Person', 'name': post.value.authorName } : { '@type': 'Organization', 'name': companyName.value, 'url': siteUrl },
          'publisher': { '@type': 'Organization', 'name': companyName.value, 'url': siteUrl, 'logo': { '@type': 'ImageObject', 'url': `${siteUrl}/apple-touch-icon.png` } }
        },
        breadcrumbLd([
          { name: 'Blog', url: `${siteUrl}/blog` },
          ...(post.value?.category ? [{ name: post.value.category.name, url: `${siteUrl}/blog/kategori/${post.value.category.slug}` }] : []),
          { name: post.value?.title ?? '', url: url.value }
        ])
      ]
    })
  }]
}))

const shareLinks = computed(() => {
  const text = encodeURIComponent(post.value?.title ?? '')
  const link = encodeURIComponent(url.value)
  return [
    { label: 'WhatsApp', icon: 'i-simple-icons-whatsapp', href: `https://wa.me/?text=${text}%20${link}` },
    { label: 'Facebook', icon: 'i-simple-icons-facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${link}` },
    { label: 'X', icon: 'i-simple-icons-x', href: `https://x.com/intent/post?text=${text}&url=${link}` },
    { label: 'Threads', icon: 'i-simple-icons-threads', href: `https://www.threads.net/intent/post?text=${text}%20${link}` }
  ]
})
</script>

<template>
  <article
    v-if="post"
    class="pb-16"
  >
    <UContainer class="max-w-3xl pt-8 sm:pt-14 space-y-5">
      <nav
        :aria-label="t('blog.breadcrumb')"
        class="text-sm text-muted"
      >
        <ol class="flex flex-wrap items-center gap-1.5">
          <li>
            <NuxtLink
              :to="localePath('/blog')"
              class="hover:text-default"
            >Blog</NuxtLink>
          </li>
          <template v-if="post.category">
            <li aria-hidden="true">
              /
            </li>
            <li>
              <NuxtLink
                :to="localePath(`/blog/kategori/${post.category.slug}`)"
                class="font-medium text-primary hover:underline"
              >{{ post.category.name }}</NuxtLink>
            </li>
          </template>
        </ol>
      </nav>
      <h1 class="text-3xl sm:text-5xl font-bold leading-tight text-highlighted text-balance">
        {{ post.title }}
      </h1>
      <p class="text-lg text-muted">
        {{ post.excerpt }}
      </p>
      <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-dimmed">
        <span v-if="post.authorName">{{ t('blog.by', { name: post.authorName }) }}</span>
        <span
          v-if="post.authorName"
          aria-hidden="true"
        >·</span>
        <time :datetime="post.publishedAt">{{ formatDate(post.publishedAt, { locale }) }}</time>
        <span aria-hidden="true">·</span>
        <span>{{ t('blog.readMinutes', { n: post.readingMinutes }) }}</span>
        <template v-if="updatedDiffers">
          <span aria-hidden="true">·</span>
          <time :datetime="post.updatedAt">{{ t('blog.updated', { date: formatDate(post.updatedAt, { locale }) }) }}</time>
        </template>
      </p>
    </UContainer>

    <UContainer
      v-if="post.coverImageUrl"
      class="max-w-5xl mt-8"
    >
      <img
        :src="post.coverImageUrl"
        :alt="post.coverImageAlt || post.title"
        width="1200"
        height="630"
        fetchpriority="high"
        class="w-full aspect-[1200/630] object-cover rounded-2xl bg-elevated"
      >
    </UContainer>

    <UContainer class="max-w-3xl mt-10">
      <details
        v-if="post.toc.length >= 3"
        class="mb-8 rounded-xl ring-1 ring-(--landing-hairline) bg-(--landing-card) p-4"
        open
      >
        <summary class="cursor-pointer font-semibold text-highlighted">
          {{ t('blog.toc') }}
        </summary>
        <ol class="mt-3 space-y-1.5 text-sm">
          <li
            v-for="item in post.toc"
            :key="item.id"
            :class="item.level === 3 && 'ps-4'"
          >
            <a
              :href="`#${item.id}`"
              class="text-muted hover:text-primary"
            >{{ item.text }}</a>
          </li>
        </ol>
      </details>
      <!-- Sanitized on save (server/core/blog/html.ts) -->
      <!-- eslint-disable vue/no-v-html -->
      <div
        class="blog-prose prose prose-neutral dark:prose-invert prose-lg max-w-none prose-headings:scroll-mt-24 prose-a:text-primary prose-img:rounded-xl"
        v-html="post.html"
      />
      <!-- eslint-enable vue/no-v-html -->

      <div
        v-if="post.tags.length"
        class="mt-10 flex flex-wrap items-center gap-2"
      >
        <span class="text-sm text-muted">{{ t('blog.tags') }}:</span>
        <UButton
          v-for="tag in post.tags"
          :key="tag.slug"
          :to="localePath(`/blog/tag/${tag.slug}`)"
          size="sm"
          color="neutral"
          variant="soft"
          class="rounded-full"
          :label="`#${tag.name}`"
        />
      </div>
      <div class="mt-6 flex items-center gap-2 border-t border-(--landing-hairline) pt-6">
        <span class="text-sm text-muted me-1">{{ t('blog.share') }}</span>
        <UButton
          v-for="s in shareLinks"
          :key="s.label"
          :to="s.href"
          target="_blank"
          rel="noopener"
          :icon="s.icon"
          :aria-label="s.label"
          color="neutral"
          variant="ghost"
        />
      </div>

      <section class="mt-12 rounded-2xl bg-primary/10 p-6 sm:p-8 text-center space-y-3">
        <h2 class="text-xl sm:text-2xl font-bold text-highlighted">
          {{ t('blog.ctaTitle') }}
        </h2>
        <p class="text-muted">
          {{ t('blog.ctaBody') }}
        </p>
        <UButton
          :to="localePath('/app/auth/register')"
          size="lg"
          class="rounded-full px-6"
          :label="t('landing.ctaRegister')"
        />
      </section>
    </UContainer>

    <UContainer
      v-if="post.related.length"
      class="mt-16 space-y-6"
    >
      <h2 class="text-2xl font-bold text-highlighted">
        {{ t('blog.related') }}
      </h2>
      <div class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <BlogPostCard
          v-for="item in post.related"
          :key="item.slug"
          :post="item"
        />
      </div>
      <p>
        <UButton
          :to="localePath('/blog')"
          variant="link"
          class="px-0"
          trailing-icon="i-lucide-arrow-right"
          :label="t('blog.back')"
        />
      </p>
    </UContainer>
  </article>
</template>
