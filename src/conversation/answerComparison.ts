import type { Simulation } from '../platform/desktop'
import type { Turn } from './types'

export type AnswerOption = {
  key: string
  turn?: Turn
  run?: Simulation
  index: number
  question: string
  answer?: string
  status: string
}
export function savedAnswers(project: string, turns: Turn[], runs: Simulation[], firstRun?: string) {
  const options: AnswerOption[] = []
  const records = new Map(runs.filter((r) => r.projectId === project).map((r) => [r.id, r]))
  for (const turn of turns) {
    if (turn.externalAnswer)
      options.push({
        key: 'paste-' + turn.id,
        turn,
        index: 0,
        question: turn.question,
        answer: turn.externalAnswer,
        status: 'Pasted · Unverified',
      })
    turn.runs.forEach((id, position) => {
      const run = records.get(id)
      if (run?.state === 'Working' && (!firstRun || run.chat?.comparison?.firstRun !== firstRun)) return
      const first = run?.attempts[0]
      options.push({
        key: id,
        turn,
        run,
        index: 0,
        question: turn.question,
        answer: first && typeof first.response === 'string' ? first.response : undefined,
        status: (position ? 'Retry ' + position + ' · ' : '') + (run?.state ?? 'Missing record'),
      })
    })
  }
  for (const run of records.values()) {
    if (run.chat || run.state === 'Working') continue
    run.attempts.slice(0, run.calls).forEach((a, index) => {
      if (a.request.role !== 'worker') return
      options.push({
        key: run.id + ':' + index,
        run,
        index,
        question: a.title,
        answer: typeof a.response === 'string' ? a.response : undefined,
        status: (run.delegatedFrom ? 'Challenge · ' : 'Worker · ') + a.state,
      })
    })
  }
  return options
}

function fields(option: AnswerOption) {
  const { run, turn, index } = option
  const attempt = run?.attempts[index]
  const request = attempt?.request
  const chat = turn && request?.role === 'conversation' && request.taskId === turn.id ? run?.chat : undefined
  const settings = run?.settings
  const comparable =
    settings?.mode &&
    settings.scenario &&
    settings.preferences != null &&
    settings.instructions != null &&
    run?.skill &&
    attempt?.model &&
    request?.role
  const materials = chat?.materials
  return {
    Question:
      chat && turn && request?.text.endsWith('Current question\n' + turn.question) ? turn.question : undefined,
    Guidance: chat?.guidance,
    'History in order': chat?.history,
    'Evidence text': materials?.every((m) => m.text != null && m.title != null && m.id)
      ? materials.map((m) => [m.id, m.title, m.text])
      : undefined,
    Locators: materials?.every((m) => typeof m.locator === 'string') ? materials.map((m) => m.locator) : undefined,
    Revisions: materials?.every((m) => m.revision !== undefined)
      ? materials.map((m) => m.revision ?? 'Supplied excerpt')
      : undefined,
    'Request settings': comparable
      ? {
          skill: run.skill,
          role: request.role,
          mode: settings.mode,
          instructions: settings.instructions,
          preferences: settings.preferences,
          scenario: settings.scenario,
          modelOptions: attempt.model.split('?')[1] ?? '',
        }
      : undefined,
    'Exact recorded request': request?.text || undefined,
  }
}

// Omitted exchanges can differ even when the actual requests match.
export function compareAnswers(a: AnswerOption, b: AnswerOption) {
  const left = fields(a),
    right = fields(b)
  const rows = (Object.keys(left) as (keyof typeof left)[]).map((label) => {
    const first = left[label],
      second = right[label]
    const status =
      first == null || second == null
        ? 'Unverifiable'
        : JSON.stringify(first) === JSON.stringify(second)
          ? 'Matching'
          : 'Different'
    return { label, first, second, status }
  })
  const challenge = a.run?.delegatedFrom || b.run?.delegatedFrom
  function includes(own: AnswerOption, other: AnswerOption) {
    return !!other.turn && own.run?.chat?.history.includes(other.turn.id)
  }
  const inText = (own: AnswerOption, other: AnswerOption) =>
    !!other.answer && own.run?.attempts[own.index]?.request.text.includes(other.answer)
  const exposure = challenge
    ? 'A Challenge received a previous answer. This is a critique.'
    : includes(a, b) || includes(b, a)
      ? 'One recorded history includes the other turn.'
      : inText(a, b) || inText(b, a)
        ? 'The other answer text appears in a request. Check the original context.'
        : !a.run?.chat || !b.run?.chat
          ? 'Exposure cannot be verified.'
          : 'Neither recorded history includes the other turn. Other exposure cannot be ruled out.'
  const summary = rows.some((r) => r.status === 'Different')
    ? 'Different inputs'
    : !a.answer ||
        !b.answer ||
        a.run?.state !== 'Completed' ||
        b.run?.state !== 'Completed' ||
        rows.some((r) => r.status === 'Unverifiable')
      ? 'Inputs unverifiable'
      : 'Matching recorded inputs'
  const first = a.run?.chat?.omissions
  const second = b.run?.chat?.omissions
  const omissions =
    !first || !second ? 'Unverifiable' : JSON.stringify(first) === JSON.stringify(second) ? 'Matching' : 'Different'
  return { rows, summary, exposure, omissions }
}
