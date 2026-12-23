import type { Omission } from './types'

const reasons: Record<Omission['reason'], [string, string]> = {
  questionOnly: ['Question alone is on.', 'Turn it off to review context.'],
  excluded: ['Excluded by choice.', 'Check this entry to include it.'],
  notReattached: [
    'Only the earlier question and answer are included.',
    'Use Include in follow-up under that question or select the project source.',
  ],
  missingReply: ['No saved reply.', 'A complete question and answer are required.'],
  unfinishedReply: ['Reply unfinished.', 'Inspect this attempt before considering a retry.'],
  doesNotFit: ['This exchange does not fit.', 'Remove other context or choose a destination with more room.'],
  afterLimit: [
    'A more recent exchange did not fit.',
    'Free space for it or exclude it to reconsider older history.',
  ],
}

export function OmissionNote({ row, recorded }: { row?: Omission; recorded?: boolean }) {
  if (!row || !reasons[row.reason]) return <small>Omission details unavailable.</small>
  const [why, action] = reasons[row.reason]
  return (
    <small className="omission-note">
      {why}
      {row.bytes != null && ' ' + row.bytes.toLocaleString() + ' UTF-8 bytes.'}
      {row.remaining != null &&
        (row.reason === 'doesNotFit' || row.reason === 'afterLimit') &&
        ' ' + row.remaining.toLocaleString() + ' bytes remained at this point.'}
      {!recorded && ' ' + action}
    </small>
  )
}
