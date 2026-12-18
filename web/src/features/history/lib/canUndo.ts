import type { Event } from '../../requests'

// True when some update has not been undone. This only decides whether the button is
// enabled. The history service enforces the rule.
export function canUndo(events: readonly Event[]): boolean {
  const undoneIds = new Set(events.flatMap((event) => (event.type === 'request.undone' ? [event.undoes] : [])))
  return events.some((event) => event.type === 'request.updated' && !undoneIds.has(event.id))
}
