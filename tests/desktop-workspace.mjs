import assert from 'node:assert/strict'
import { connections, compactPicker, composition, controls, layers, frame } from './workspace/appearance.mjs'
import { regression, actions, find, travel, outline, keys } from './workspace/navigation.mjs'
import { offlineReview } from './workspace/presentation.mjs'
import { planBatch } from './workspace/plan.mjs'
import { reviewPaths, pinnedDecision, reviewQueue } from './workspace/decisions.mjs'
import { sentenceReview } from './workspace/sentences.mjs'
import { fileEvidence } from './workspace/file-evidence.mjs'
import { deletion } from './workspace/deletion.mjs'
import { readingPreview, personal, shelf, layout, presets, portable } from './workspace/preferences.mjs'
import { insertions, sources, materials, ask, recall, parked, paste, prompts } from './workspace/composer.mjs'
import { kept, budget, omissions, savedReply, recoverQuestion } from './workspace/requests.mjs'
import {
  evidence,
  recheckEvidence,
  comparison,
  comparisonReading,
  checklist,
  presentation,
} from './workspace/review.mjs'
import { paired, pairRecovery, pairChanges, pairInFlight, pairPassage } from './workspace/paired.mjs'
import { tables, records, manual, locations, assisted, reviewChoices } from './workspace/sources.mjs'
import {
  readingAnchor,
  passageReturn,
  math,
  markdown,
  csv,
  pdf,
  passage,
  paperReview,
} from './workspace/reading.mjs'
import { treeMap, deepTree, inspector, graphMap, referenceLibrary } from './workspace/maps.mjs'
import { alerts, usage, runDelivery, first } from './workspace/activity.mjs'

export async function testWorkspace(launch, quit) {
  const requested = process.argv
    .find((s) => s.startsWith('--suite='))
    ?.slice(8)
    .split(',')
  const suites = {
    controls,
    composition,
    compactPicker,
    connections,
    layers,
    frame,
    regression,
    actions,
    personal,
    readingPreview,
    find,
    travel,
    outline,
    keys,
    shelf,
    layout,
    treeMap,
    deepTree,
    inspector,
    graphMap,
    referenceLibrary,
    presets,
    sources,
    materials,
    ask,
    recall,
    parked,
    budget,
    paste,
    prompts,
    insertions,
    evidence,
    recheckEvidence,
    reviewPaths,
    sentenceReview,
    fileEvidence,
    deletion,
    reviewQueue,
    pinnedDecision,
    planBatch,
    tables,
    records,
    alerts,
    usage,
    runDelivery,
    first,
    manual,
    locations,
    math,
    markdown,
    readingAnchor,
    passageReturn,
    pdf,
    paperReview,
    comparison,
    comparisonReading,
    paired,
    pairRecovery,
    pairChanges,
    pairInFlight,
    pairPassage,
    checklist,
    presentation,
    offlineReview,
    portable,
    kept,
    recoverQuestion,
    omissions,
    savedReply,
    assisted,
    reviewChoices,
    csv,
    passage,
  }
  for (const name of requested ?? Object.keys(suites)) {
    assert.ok(Object.hasOwn(suites, name), 'Unknown workspace suite ' + name)
    await suites[name](launch, quit)
  }
}
