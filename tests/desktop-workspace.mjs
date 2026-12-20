import assert from 'node:assert/strict'
import { regression, actions, find, travel, outline, keys } from './workspace/navigation.mjs'
import { personal, shelf, layout, presets, portable } from './workspace/preferences.mjs'
import { sources, ask, recall, parked, paste, prompts } from './workspace/composer.mjs'
import { kept, budget, omissions } from './workspace/requests.mjs'
import { evidence, comparison, checklist, presentation } from './workspace/review.mjs'
import { paired, pairRecovery, pairChanges, pairInFlight, pairPassage } from './workspace/paired.mjs'
import { tables, manual, assisted } from './workspace/sources.mjs'
import { math, csv, pdf, passage } from './workspace/reading.mjs'
import { alerts, usage, first } from './workspace/activity.mjs'

export async function testWorkspace(launch, quit) {
  const requested = process.argv
    .find((s) => s.startsWith('--suite='))
    ?.slice(8)
    .split(',')
  const suites = {
    regression,
    actions,
    personal,
    find,
    travel,
    outline,
    keys,
    shelf,
    layout,
    presets,
    sources,
    ask,
    recall,
    parked,
    budget,
    paste,
    prompts,
    evidence,
    tables,
    alerts,
    usage,
    first,
    manual,
    math,
    pdf,
    comparison,
    paired,
    pairRecovery,
    pairChanges,
    pairInFlight,
    pairPassage,
    checklist,
    presentation,
    portable,
    kept,
    omissions,
    assisted,
    csv,
    passage,
  }
  for (const name of requested ?? Object.keys(suites)) {
    assert.ok(Object.hasOwn(suites, name), 'Unknown workspace suite ' + name)
    await suites[name](launch, quit)
  }
}
