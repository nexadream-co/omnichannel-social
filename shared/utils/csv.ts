/**
 * Small CSV helpers for spreadsheet import and export (RFC 4180 quoting). Export starts with a UTF-8 BOM so Excel
 * opens Bahasa text and "Rp" correctly; import accepts comma or semicolon (Excel in Indonesian locales saves with ;).
 */
export type CsvCell = string | number | boolean | null | undefined

function quote(cell: CsvCell): string {
  if (cell === null || cell === undefined) return ''
  const text = String(cell)
  // A leading = + - @ would run as a formula when opened in a spreadsheet; prefix it so it stays text.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(rows: CsvCell[][]): string {
  return '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\r\n') + '\r\n'
}

/** The delimiter of the first line: whichever of , and ; appears more often outside quotes. */
function detectDelimiter(text: string): ',' | ';' {
  let commas = 0
  let semicolons = 0
  let quoted = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    else if (!quoted && char === ',') commas++
    else if (!quoted && char === ';') semicolons++
    else if (!quoted && (char === '\n' || char === '\r')) break
  }
  return semicolons > commas ? ';' : ','
}

/** Rows of trimmed cells; blank lines are dropped. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  const delimiter = detectDelimiter(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === delimiter) {
      row.push(cell.trim())
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell.trim())
      if (row.some(value => value !== '')) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }
  row.push(cell.trim())
  if (row.some(value => value !== '')) rows.push(row)
  return rows
}
