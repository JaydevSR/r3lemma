import type { Item } from './model'

// Keep DOI spelling for display. Only the identity comparison folds its case.
export function sourceUrl(value?: string) {
  const raw = value?.trim().replace(/^doi:\s*/i, '')
  if (!raw || /\s/.test(raw)) return
  const doi = /^10\.\d{4,9}\/.+/.test(raw)
  if (!doi && !/^https?:\/\/[^/]/i.test(raw)) return
  try {
    const url = new URL(doi ? 'https://doi.org/' + raw : raw)
    if (url.username || url.password) return
    if (/^(dx\.)?doi\.org$/i.test(url.hostname)) {
      if (!/^\/10\.\d{4,9}\/.+/.test(url.pathname)) return
      return 'https://doi.org' + url.pathname
    }
    return url.href
  } catch {
    return
  }
}

type Source = Pick<Item, 'title' | 'citation' | 'year' | 'url'>

function sourceKey(source: Source) {
  const url = sourceUrl(source.url)
  if (url) return url.startsWith('https://doi.org/') ? url.toLowerCase() : url
  return JSON.stringify(
    [source.title, source.citation, source.year].map((s) =>
      (s || '').trim().replace(/\s+/g, ' ').toLowerCase(),
    ),
  )
}

export function duplicateReference(items: Item[], source: Source, excludeId?: string) {
  const key = sourceKey(source)
  return items.find((item) => item.kind === 'Reference' && item.id !== excludeId && sourceKey(item) === key)
}
