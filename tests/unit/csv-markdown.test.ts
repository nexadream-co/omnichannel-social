import { describe, expect, it } from 'vitest'
import { markdownLite } from '../../app/utils/markdown-lite'
import { parseCsv, toCsv } from '../../shared/utils/csv'

describe('csv', () => {
  it('round-trips quotes, commas, semicolons and new lines, and neutralises formulas', () => {
    const csv = toCsv([['Nama', 'Catatan'], ['Kaos "Oversize"', 'a, b; c\nbaris 2'], ['=1+1', null]])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(parseCsv(csv)).toEqual([['Nama', 'Catatan'], ['Kaos "Oversize"', 'a, b; c\nbaris 2'], ['\'=1+1', '']])
  })

  it('reads semicolon files (Excel, Indonesian locale) and drops blank lines', () => {
    expect(parseCsv('Link;Harga\r\n\r\nhttps://x.id/a;"1.000,50"\n')).toEqual([['Link', 'Harga'], ['https://x.id/a', '1.000,50']])
  })
})

describe('markdownLite', () => {
  it('renders headings, lists, bold, code and http links, and escapes HTML', () => {
    const html = markdownLite('## 0.1.0 (Draft)\n\n- **Baru** `kode` [lihat](https://socialz.id)\n- <script>x</script>\n\n[bad](javascript:alert(1))')
    expect(html).toContain('<h3>0.1.0 (Draft)</h3>')
    expect(html).toContain('<li><strong>Baru</strong> <code>kode</code> <a href="https://socialz.id" target="_blank" rel="noopener">lihat</a></li>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('href="javascript')
  })
})
