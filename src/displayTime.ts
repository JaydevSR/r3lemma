// UTC timestamps are also version identifiers. Format only the display
// label, keeping the original identifier for provenance and comparisons.
const dateTime = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
export function displayTime(value: string) {
  if (!/^\d{4}-\d\d-\d\dT/.test(value)) return value
  const time = Date.parse(value)
  return Number.isFinite(time) ? dateTime.format(time) : value
}
