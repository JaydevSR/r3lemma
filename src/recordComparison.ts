import { parseTable, separators, type TableRecord } from './conversation/table'

export type RecordSource = { text: string; offset: number }

// Only align complete tables with the same unambiguous heading and number
// of records. A position is a position, never a join on a repeated value.
export function compareRecords(before: string, after: string) {
  if (!before || !after || before === after || Math.max(before.length, after.length) > 160_000) return
  const head = before.split(/\r?\n/, 1)[0]
  if (!head || head !== after.split(/\r?\n/, 1)[0]) return
  for (const separator of separators) {
    if (!head.includes(separator)) continue
    const a = parseTable(before, separator)
    if (a.error || a.limited || a.total < 2) continue
    const b = parseTable(after, separator)
    if (b.error || b.limited || b.total !== a.total || b.columns !== a.columns) continue
    const [header, ...old] = a.records
    const [next, ...current] = b.records
    if (header.last !== 1 || next.last !== 1) continue
    const headings = header.cells
    const names = headings.map((s) => s.trim())
    if (names.some((s) => !s || s.length > 80 || !/\p{L}/u.test(s)) || new Set(names).size !== names.length)
      continue
    const changed = current.map((r, i) => r.cells.flatMap((v, j) => (v !== old[i].cells[j] ? [j] : [])))
    const affected = changed.flatMap((columns, i) => (columns.length ? [i] : []))
    if (!affected.length) continue
    return { headings, old, current, changed, affected, rows: current.map((r) => r.cells) }
  }
}

export type ComparedRecords = NonNullable<ReturnType<typeof compareRecords>>

export function summarySource(material: string): RecordSource | undefined {
  try {
    const data = JSON.parse(material)
    if (!Array.isArray(data) || data.length !== 13 || typeof data[2] !== 'string') return
    const prefix = data.slice(0, 2).filter(Boolean)
    return { text: data[2], offset: prefix.length ? prefix.join('\n').split('\n').length : 0 }
  } catch {
    return
  }
}

// Only display arithmetic for plain, bounded base-ten quantities. Preserve
// significant trailing zeroes and avoid binary rounding or treating a blank
// field, scientific notation, unit or percentage as a different quantity.
function fixed(value: string) {
  const match = /^([+-]?)(\d{1,32})(?:\.(\d{1,24}))?$/.exec(value)
  if (match) return { digits: BigInt(match[1] + match[2] + (match[3] ?? '')), scale: match[3]?.length ?? 0 }
}

export function absoluteDifference(left: string, right: string) {
  const a = fixed(left),
    b = fixed(right)
  if (!a || !b) return
  const scale = Math.max(a.scale, b.scale)
  const delta = a.digits * 10n ** BigInt(scale - a.scale) - b.digits * 10n ** BigInt(scale - b.scale)
  const swap = delta < 0n
  const digits = (swap ? -delta : delta).toString().padStart(scale + 1, '0')
  const result = scale ? digits.slice(0, -scale) + '.' + digits.slice(-scale) : digits
  return { swap, result }
}

// Match all but one *other* column by exact text. Do not select among
// repeated settings, infer which variable matters or propose a conclusion.
export function pairedDifferences(t: ComparedRecords, row: number) {
  const { headings, rows, changed } = t
  if (changed[row].length !== 1 || headings.length < 3 || rows[row].some((s) => !s.trim())) return []
  const value = changed[row][0]
  const at = rows[row]
  return rows.flatMap((other, index) => {
    if (index === row || changed[index].length) return []
    const varies = other.flatMap((v, j) => (j !== value && v !== at[j] ? [j] : []))
    if (varies.length !== 1 || !other[varies[0]].trim()) return []
    const diff = absoluteDifference(at[value], other[value])
    if (!diff) return []
    const col = varies[0]
    const [from, to] = diff.swap ? [index, row] : [row, index]
    const term = (i: number) => (rows[i][value].startsWith('-') ? '(' + rows[i][value] + ')' : rows[i][value])
    return [
      {
        from,
        to,
        fixed: headings.flatMap((h, j) => (j !== value && j !== col ? [h + ' = ' + at[j]] : [])).join(' · '),
        variable: headings[col] + ' from ' + rows[from][col] + ' to ' + rows[to][col],
        expression: term(from) + ' − ' + term(to) + ' = ' + diff.result,
      },
    ]
  })
}

export function atLine(record: TableRecord, offset: number, start: number, count: number) {
  return count > 0 && record.first + offset <= start + count && record.last + offset > start
}

// These offsets are presentation metadata from the local inspection. They
// exclude the recorded title and locator, which may themselves be multiline.
export function requestSource(text: string | null, excerptLines?: number): RecordSource | undefined {
  if (!text) return
  const lines = text.split('\n')
  if (excerptLines !== undefined) return { text: lines.slice(excerptLines).join('\n'), offset: excerptLines }
  // Structured project requests include a field name on the first line of
  // the summary. Decline ambiguous or partial labels and non-table suffixes.
  const label = 'Current understanding — '
  const offset = lines.findIndex((line) => line.startsWith(label))
  if (
    offset < 1 ||
    !lines.some((line) => line.startsWith('Data — ')) ||
    lines.some((line, i) => i > offset && line.includes(' — '))
  )
    return
  return { text: lines.slice(offset).join('\n').slice(label.length), offset }
}
