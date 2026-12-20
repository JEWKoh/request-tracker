import type { Conflict, Fields } from './draft.js'
import type { Changes } from './types.js'

export type MergePlan = { changes: Changes; conflicts: Conflict[] }

const FIELDS = ['title', 'priority', 'status', 'assignee'] as const

// A three-way merge of one draft into the live request, field by field. `base` is the request right after the
// branch point, `mine` is the draft and `theirs` is the live request. `changes` holds the values to write to the
// live request. A field is changed on a side when its value differs from `base`, so a value set back to `base`
// is not a change.
export function planMerge(base: Fields, mine: Fields, theirs: Fields): MergePlan {
  const changes: Changes = {}
  for (const field of FIELDS) {
    if (mine[field] === base[field]) continue
    if (theirs[field] === base[field]) {
      Object.assign(changes, { [field]: mine[field] })
    } else if (mine[field] !== theirs[field]) {
      // Both sides changed the field to different values. Task 5.3 handles this case.
      throw new Error(`Field ${field} changed on both sides to different values.`)
    }
  }
  return { changes, conflicts: [] }
}
