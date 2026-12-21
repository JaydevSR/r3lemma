export const separators = [',', '\t', ';'] as const
export type Separator = (typeof separators)[number]
export type TextRange = { start: number; end: number }
export type TableRecord = TextRange & { first: number; last: number; cells: string[]; columns: number }
export const recordLimit = 500
export const columnLimit = 24

// Offsets are in the canonical JS string. Never reconstruct the selected text
// from the parsed cells, even when the preview fits on one screen.
export function parseTable(text: string, separator: Separator) {
  const records: TableRecord[] = []
  let start = 0,
    line = 1,
    first = 1,
    value = '',
    quoted = false,
    closed = false
  let cells: string[] = [],
    columns = 0,
    total = 0,
    maxColumns = 0,
    expected = 0
  let error = ''
  const cell = () => {
    if (columns < columnLimit && total < recordLimit) cells.push(value)
    columns++
    value = ''
    closed = false
  }
  const record = (end: number) => {
    cell()
    if (!expected) expected = columns
    if (columns !== expected) {
      error =
        'Uneven column count at line ' +
        first +
        '. Expected ' +
        expected +
        ' fields but found ' +
        columns +
        '. Check the delimiter or use Source.'
      return
    }
    if (total < recordLimit) records.push({ start, end, first, last: line, cells, columns })
    maxColumns = Math.max(maxColumns, columns)
    total++
    cells = []
    columns = 0
    start = end + 1
    first = ++line
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          value += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        value += c
        if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) line++
      }
    } else if (c === separator) cell()
    else if (c === '\n' || c === '\r') {
      record(i)
      if (error) break
      if (c === '\r' && text[i + 1] === '\n') start = ++i + 1
    } else if (closed || (c === '"' && value)) {
      error = 'Ambiguous quoting at line ' + line + '. Review Source before attaching.'
      break
    } else if (c === '"') quoted = true
    else value += c
  }
  if (quoted) error = 'Unclosed quote at line ' + first + '. Review Source before attaching.'
  if (!error && start < text.length) record(text.length)
  if (!error && maxColumns < 2) error = 'No column separator found. Check the delimiter or use Source.'
  return {
    records,
    total,
    columns: maxColumns,
    error,
    limited: total > recordLimit || maxColumns > columnLimit,
  }
}
export function recordLocation(record: TableRecord) {
  return record.first === record.last ? 'Line ' + record.first : 'Lines ' + record.first + '–' + record.last
}
export function lineLocator(text: string, { start, end }: TextRange) {
  const from = text.slice(0, start).split('\n').length
  const to = from + text.slice(start, end).replace(/\n$/, '').split('\n').length - 1
  return 'Lines ' + from + '–' + to
}
export function byteOffsets(text: string, { start, end }: TextRange) {
  const encoder = new TextEncoder()
  const offset = encoder.encode(text.slice(0, start)).length
  return { start: offset, end: offset + encoder.encode(text.slice(start, end)).length }
}
