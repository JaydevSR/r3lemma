export type Block = { oldStart: number; newStart: number; oldCount: number; newCount: number }
export function lineChanges(before: string, after: string) {
  const old = before.split('\n'),
    current = after.split('\n')
  let start = 0,
    m = old.length,
    n = current.length
  while (start < m && start < n && old[start] === current[start]) start++
  while (m > start && n > start && old[m - 1] === current[n - 1]) {
    m--
    n--
  }
  const blocks: Block[] = []
  const rows = m - start,
    cols = n - start
  const grouped = (rows + 1) * (cols + 1) > 400_000
  if (rows && cols && !grouped) {
    // LCS on the changed middle only. Large unmatched regions stay a single
    // exact range instead of allocating a matrix proportional to the file.
    const width = cols + 1
    const lcs = new Uint32Array((rows + 1) * width)
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        const offset = i * width + j
        lcs[offset] =
          old[start + i] === current[start + j]
            ? lcs[offset + width + 1] + 1
            : Math.max(lcs[offset + width], lcs[offset + 1])
      }
    }
    for (let i = 0, j = 0; i < rows || j < cols;) {
      if (i < rows && j < cols && old[start + i] === current[start + j]) {
        i++
        j++
        continue
      }
      const a = i,
        b = j
      while (i < rows || j < cols) {
        if (i < rows && j < cols && old[start + i] === current[start + j]) break
        if (j === cols || (i < rows && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) i++
        else j++
      }
      blocks.push({ oldStart: start + a, newStart: start + b, oldCount: i - a, newCount: j - b })
    }
  } else if (rows || cols) blocks.push({ oldStart: start, newStart: start, oldCount: rows, newCount: cols })
  return { old, current, blocks, grouped }
}

export function changedSpan(left: string, right: string) {
  // Count whole code points when finding the common prefix and suffix.
  const a = Array.from(left),
    b = Array.from(right)
  let start = 0,
    end = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end])
    end++
  return [
    a.slice(0, start).join(''),
    a.slice(start, a.length - end).join(''),
    a.slice(a.length - end).join(''),
  ]
}
