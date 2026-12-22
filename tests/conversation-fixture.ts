export { example } from '../src/example'
export { sendKey, sendsOnEnter } from '../src/conversation/sendKeys'
export { passageAt, locatePassage, uniqueStart } from '../src/conversation/quote'
export { concerns, locateQuote } from '../src/impact'
export { parseHandoff, passages } from '../src/conversation/handoff'
export { changeText, keepPassage, replaceOnce } from '../src/conversation/passages'
export { VisitLog, availableVisit } from '../src/desktop/history'
export { captureKey, bindingIssue, showKey } from '../src/desktop/shortcuts'
export { lineChanges, changedSpan } from '../src/evidenceDiff'
export { parseTable, lineLocator, byteOffsets } from '../src/conversation/table'
export { RunEvents, eventText } from '../src/desktop/runEvents'
export { projectUsage, usageTotals, groupUsage, initialUsage } from '../src/usageReport'
export { mathSegments, parseProse } from '../src/conversation/math'
export { savedAnswers, compareAnswers } from '../src/conversation/answerComparison'

export { answerTables, exportCsv } from '../src/conversation/answerTable'
export {
  compareRecords,
  absoluteDifference,
  pairedDifferences,
  requestSource,
  summarySource,
  atLine,
} from '../src/recordComparison'
