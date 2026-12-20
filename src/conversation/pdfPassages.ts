import { desktop } from '../platform/desktop'
import type { Draft, Excerpt, PdfBinding } from './types'

export function isSavedPdf(e: Excerpt) {
  return e.locator.startsWith('PDF · Physical page ')
}

export function asManual(e: Excerpt): Excerpt {
  const location = e.locator.replace(
    / · (?:Reviewed extraction|(?:Edited transcription|Uncertain extraction) · Unverified)$/,
    '',
  )
  return { ...e, locator: 'Unverified manual copy · ' + location }
}

export function releasePassages(bindings?: PdfBinding[]) {
  for (const entry of bindings ?? []) void desktop.closePdf(entry.token).catch(() => {})
}

export function checkedCopies(draft: Draft, excerpts: Excerpt[]) {
  return Promise.all(
    (draft.pdfs ?? []).flatMap((binding) => {
      const excerpt = excerpts.find((e) => e.id === binding.id)
      return excerpt ? [desktop.checkPdfPassage({ binding, excerpt })] : []
    }),
  )
}
