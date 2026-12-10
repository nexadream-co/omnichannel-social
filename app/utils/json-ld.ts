/** JSON-LD for a <script type="application/ld+json">: `<` is escaped so text from articles can never close the tag. */
export function jsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

export function breadcrumbLd(items: { name: string, url: string }[]) {
  return {
    '@type': 'BreadcrumbList',
    'itemListElement': items.map((item, index) => ({ '@type': 'ListItem', 'position': index + 1, 'name': item.name, 'item': item.url }))
  }
}
