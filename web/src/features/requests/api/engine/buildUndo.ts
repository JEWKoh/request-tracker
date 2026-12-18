import type { Event } from '../schemas'
import { reduce } from './reducer'

type UpdateChanges = Extract<Event, { type: 'request.updated' }>['changes']
export type UndoPlan = { target: Event; changes: UpdateChanges }

// web's own copy of the history buildUndo. Returns the latest update that has not been
// undone and the values its fields had immediately before it, or null for nothing to undo.
export function buildUndo(events: readonly Event[], requestId: string): UndoPlan | null {
  const ownEvents = events.filter((event) => event.requestId === requestId)
  const undoneIds = new Set(ownEvents.flatMap((event) => (event.type === 'request.undone' ? [event.undoes] : [])))
  const target = ownEvents.findLast((event) => event.type === 'request.updated' && !undoneIds.has(event.id))
  if (!target) return null

  const before = reduce(events.filter((event) => event.seq < target.seq)).find((request) => request.id === requestId)
  if (!before) {
    throw new Error(`Event seq ${target.seq} refers to a request with no earlier request.created event`)
  }

  const fields = Object.keys(target.changes) as (keyof UpdateChanges)[]
  const changes = Object.fromEntries(fields.map((field) => [field, before[field]])) as UpdateChanges
  return { target, changes }
}
