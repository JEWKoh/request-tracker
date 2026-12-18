import { reduce } from './reducer.js'
import type { Changes, Event } from './types.js'

export type UndoPlan = { target: Event; changes: Changes }

// Returns the update to undo and the values its fields had immediately before it,
// or null when there is nothing to undo.
export function buildUndo(events: readonly Event[], requestId: string): UndoPlan | null {
  const target = events.findLast((e) => e.requestId === requestId && e.type === 'request.updated')
  if (!target) return null

  const before = reduce(events.filter((e) => e.seq < target.seq)).find((r) => r.id === requestId)
  if (!before) return null

  const fields = Object.keys(target.changes) as (keyof Changes)[]
  const changes = Object.fromEntries(fields.map((field) => [field, before[field]])) as Changes
  return { target, changes }
}
