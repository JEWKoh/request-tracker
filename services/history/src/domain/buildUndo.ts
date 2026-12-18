import { reduce } from './reducer.js'
import type { Changes, Event } from './types.js'

export type UndoPlan = { target: Event; changes: Changes }

// Returns the update to undo and the values its fields had immediately before it,
// or null when there is nothing to undo.
export function buildUndo(events: readonly Event[], requestId: string): UndoPlan | null {
  const ownEvents = events.filter((e) => e.requestId === requestId)
  const undoneIds = new Set(ownEvents.map((e) => e.undoes))
  const target = ownEvents.findLast((e) => e.type === 'request.updated' && !undoneIds.has(e.id))
  if (!target) return null

  const before = reduce(events.filter((e) => e.seq < target.seq)).find((r) => r.id === requestId)
  // reduce has already thrown for any earlier orphaned event. This catches a target
  // that is the first event for its request.
  if (!before) {
    throw new Error(`Event seq ${target.seq} refers to a request with no earlier request.created event`)
  }

  const fields = Object.keys(target.changes) as (keyof Changes)[]
  const changes = Object.fromEntries(fields.map((field) => [field, before[field]])) as Changes
  return { target, changes }
}
