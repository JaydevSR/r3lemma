import { parseTable, recordLimit, columnLimit, type Separator } from './table'

export type AnswerTable = { start: number; end: number; line: number; format: string; rows: string[][] }
type Report = { tables: AnswerTable[]; problem: string }
type Block = { start: number; end: number; format: string }
export type HeaderMode = 'header' | 'data' | 'omit'
export type FormulaMode = 'ask' | 'original' | 'prefix'

// Only take a whole answer or an explicitly bounded block. In particular,
// never try to recover a plausible rectangle from within a damaged record.
function blocks(text: string) {
  const found: Block[] = []
  let open: { start: number; marker: string; format: string } | undefined
  let fences = false
  for (const match of text.matchAll(/^( {0,3})(\x60{3,}|~{3,})([^\r\n]*)(?:\r\n|\n|\r|$)/gm)) {
    const [, , marker, info] = match
    fences = true
    if (!open) {
      open = { start: match.index + match[0].length, marker, format: info.trim().toLowerCase() }
    } else if (marker.startsWith(open.marker) && !info.trim()) {
      if (['', 'csv', 'tsv', 'text', 'markdown', 'md'].includes(open.format)) {
        found.push({ start: open.start, end: match.index, format: open.format })
      }
      open = undefined
    }
  }
  if (!fences) found.push({ start: 0, end: text.length, format: '' })
  return { found, incomplete: !!open }
}

function pipeRows(input: string) {
  const lines = input.split(/\r\n|\n|\r/)
  if (lines.length < 3 || lines.length > recordLimit + 1) return
  const rows: string[][] = []
  for (const line of lines) {
    const trimmed = line.trim()
    // Complex Markdown, e.g. escaped separators and inline code, has no
    // unambiguous one-to-one mapping in this small table reader.
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|') || /\\\||\x60/.test(line)) return
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((s) => s.trim())
    if (cells.length < 2 || cells.length > columnLimit || (rows[0] && cells.length !== rows[0].length)) return
    rows.push(cells)
  }
  if (!rows[1].every((c) => /^:?-{3,}:?$/.test(c))) return
  return [rows[0], ...rows.slice(2)]
}
function dataRows(source: string, separator: Separator) {
  const parsed = parseTable(source, separator)
  if (parsed.error || parsed.limited || parsed.records.length < 2) return
  return parsed.records.map((r) => r.cells)
}

export function answerTables(text: string): Report {
  if (!text.includes('\n') && !text.includes('\r')) return { tables: [], problem: '' }
  const { found, incomplete } = blocks(text)
  const tables: AnswerTable[] = []
  let scanned = 0,
    line = 1
  let problem = incomplete ? 'This answer has an unclosed block. Copy the original source instead.' : ''
  for (const { start, end, format } of found) {
    line += text.slice(scanned, start).match(/\r\n|\n|\r/g)?.length ?? 0
    scanned = start
    const source = text.slice(start, end).replace(/(?:\r\n|\r|\n)$/, '')
    if (!/[,|\t]/.test(source) && !['csv', 'tsv'].includes(format)) continue
    let rows: string[][] | undefined,
      kind = ''
    if (/^\s*\|/.test(source) && format !== 'csv' && format !== 'tsv') {
      rows = pipeRows(source)
      kind = 'Markdown'
    } else if (format !== 'md' && format !== 'markdown') {
      const csv = format !== 'tsv' && dataRows(source, ',')
      const tsv = format !== 'csv' && dataRows(source, '\t')
      if (csv && tsv) {
        problem = 'Both commas and tabs could be separators. Copy the original source instead.'
        continue
      }
      rows = csv || tsv || undefined
      kind = csv ? 'CSV' : 'TSV'
      if (
        !format &&
        rows &&
        !rows.some((row) => row.some((cell) => /^[+-]?(?:\d|\.\d)/.test(cell))) &&
        !source.includes('"')
      ) {
        rows = undefined
      }
    }
    if (
      !rows ||
      source.includes('\0') ||
      rows.some((row) =>
        row.some((cell) => /^(?:\.\.\.|…|\[(?:truncated|omitted|\.\.\.|…)\])$/i.test(cell.trim())),
      )
    ) {
      const first = source.split(/\r\n|\n|\r/, 1)[0]
      if (
        !problem &&
        (['csv', 'tsv', 'md', 'markdown'].includes(format) ||
          source.includes('\t') ||
          /^\s*\|/.test(source) ||
          (first.includes(',') && (/^[+\-]?\d/m.test(source) || source.includes('"'))))
      )
        problem =
          'This table may be incomplete, ambiguous or larger than ' +
          recordLimit +
          ' rows or ' +
          columnLimit +
          ' columns. Copy the original source instead.'
      continue
    }
    tables.push({ start, end: start + source.length, line, format: kind, rows })
  }
  return { tables, problem }
}

function encodeCell(value: string) {
  return /[",\r\n]|^\s|\s$/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
}

export function exportCsv(table: AnswerTable, header: HeaderMode, mode: FormulaMode) {
  const flags: string[] = []
  const rows = header === 'omit' ? table.rows.slice(1) : table.rows
  const text = rows
    .map((row, i) =>
      row
        .map((raw, j) => {
          const flagged = /^[\t\r\n]|^[\s\u0000-\u001f\ufeff]*[=+\-@＝＋－＠]/.test(raw)
          if (flagged) flags.push('R' + (i + 1) + 'C' + (j + 1))
          return encodeCell(flagged && mode === 'prefix' ? "'" + raw : raw)
        })
        .join(','),
    )
    .join('\n')
  return { text, flags, count: rows.length, columns: rows[0].length }
}
