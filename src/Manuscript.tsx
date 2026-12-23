import { useState } from 'react'
import { FileDown, FileSearch } from 'lucide-react'
import type { Item } from './model'
import { desktop } from './platform/desktop'
import { draftQuote } from './passageReview'

function locate(text: string, wording: string) {
  const offset = text.indexOf(wording)
  if (offset < 0) return 'No exact match'
  if (text.indexOf(wording, offset + 1) >= 0) return 'Repeated match'
  return 'Line ' + text.slice(0, offset).split('\n').length
}

type Props = { item: Item; projectId: string; revision: number; pending: boolean }

export function Manuscript({ item, projectId, revision, pending }: Props) {
  const [busy, lock] = useState(false)
  const [message, report] = useState('')
  const [error, warn] = useState('')
  const [matches, show] = useState<string[]>([])
  const quotes = (item.passages ?? []).map((p) => draftQuote(item, p)).filter(Boolean)
  async function run(check: boolean) {
    lock(true)
    warn('')
    report('')
    show([])
    try {
      if (check) {
        const path = await desktop.chooseManuscript()
        if (!path) return
        const files = await desktop.listTexts([path])
        if (files.length !== 1 || !files[0].token) throw Error(files[0]?.problem || 'Select one document.')
        const { text, name } = await desktop.readText(files[0].token)
        show(quotes.map((q) => locate(text, q)))
        report('Checked ' + name + ' once. Exact text matches include comments and do not verify support.')
      } else {
        const path = await desktop.chooseSection()
        if (!path) return
        await desktop.exportSection(projectId, revision, item.id, path)
        report('Saved a Markdown copy. Later edits stay separate.')
      }
    } catch (e) {
      warn(String(e))
    } finally {
      lock(false)
    }
  }
  return (
    <details className="review-box" data-busy={busy}>
      <summary>Manuscript files</summary>
      <div className="review-stack">
        <small>Export the saved title “{item.title}” and Current understanding. This creates a new file without review history or evidence links.</small>
        <div className="ws-actions">
          <button className="ws-btn" disabled={busy || pending} onClick={() => void run(false)}>
            <FileDown /> Save Markdown…
          </button>
        </div>
        {!!quotes.length && (
          <>
            <small>Find kept wording in a Markdown or LaTeX draft on this computer. The file stays unchanged.</small>
            <div className="ws-actions">
              <button className="ws-btn" disabled={busy || pending} onClick={() => void run(true)}>
                <FileSearch /> Check draft…
              </button>
            </div>
          </>
        )}
        {error && <small role="alert">{error}</small>}
        {message && <small role="status">{message}</small>}
        {matches.map((result, i) => <p key={i}><strong>{result}</strong> · {quotes[i]}</p>)}
      </div>
    </details>
  )
}
