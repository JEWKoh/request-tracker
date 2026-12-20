import type { Conflict, Fields, Resolutions } from './draft.js'
import type { Changes } from './types.js'

// `changes` holds the values to write to the live request. `conflicts` is empty when the merge can be applied.
// When a conflicting field has no resolution, `conflicts` lists every conflicting field and `changes` is empty.
export type MergePlan = { changes: Changes; conflicts: Conflict[] }

const FIELDS = ['title', 'priority', 'status', 'assignee'] as const

// A three-way merge of one draft into the live request, field by field. `base` is the request right after the
// branch point, `mine` is the draft and `theirs` is the live request. A field is changed on a side when its value
// differs from `base`, so a value set back to `base` is not a change. A field changed on both sides to different
// values is a conflicting field, and `resolutions` chooses its value. A resolution for any other field is ignored.
export function planMerge(base: Fields, mine: Fields, theirs: Fields, resolutions: Resolutions = {}): MergePlan {
  const changes: Changes = {}
  const conflicts: Conflict[] = []
  let unresolved = false
  for (const field of FIELDS) {
    if (mine[field] === base[field]) continue
    if (theirs[field] === base[field]) {
      Object.assign(changes, { [field]: mine[field] })
      continue
    }
    if (mine[field] === theirs[field]) continue
    conflicts.push({ field, mine: mine[field], theirs: theirs[field] })
    const choice = resolutions[field]
    if (choice === 'mine') Object.assign(changes, { [field]: mine[field] })
    else if (choice === undefined) unresolved = true
  }
  return unresolved ? { changes: {}, conflicts } : { changes, conflicts: [] }
}
