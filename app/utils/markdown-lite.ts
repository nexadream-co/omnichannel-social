/**
 * Just enough Markdown for CHANGELOG.md in the back office: headings, bullet lists, paragraphs, **bold**, `code` and
 * [links](https://…). Everything is HTML-escaped first, and links must be http(s), so the output is safe for v-html.
 */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
}

export function markdownLite(source: string): string {
  const out: string[] = []
  let list = false
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(' '))}</p>`)
    paragraph = []
  }
  const closeList = () => {
    if (list) out.push('</ul>')
    list = false
  }
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trimEnd()
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      closeList()
      const level = heading[1]!.length + 1 // # → h2: the page title is the h1
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`)
    } else if (/^\s*[-*]\s+/.test(line)) {
      flush()
      if (!list) out.push('<ul>')
      list = true
      out.push(`<li>${inline(line.replace(/^\s*[-*]\s+/, ''))}</li>`)
    } else if (!line.trim()) {
      flush()
      closeList()
    } else if (list) {
      // A wrapped list item continues on the next line.
      out[out.length - 1] = out[out.length - 1]!.replace(/<\/li>$/, ` ${inline(line.trim())}</li>`)
    } else {
      paragraph.push(line.trim())
    }
  }
  flush()
  closeList()
  return out.join('\n')
}
