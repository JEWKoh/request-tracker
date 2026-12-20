import type { Changes } from '../src/domain/types.js'
import type { DraftRecord, Fields } from '../src/domain/draft.js'

// Builders for draft tests. The ids are fixed, so a record can name a request or an event from tests/events.ts.

export const DRAFT_1 = '00000000-0000-4000-8000-0000000000d1'
export const DRAFT_2 = '00000000-0000-4000-8000-0000000000d2'

export const BASE_VALUES: Fields = { title: 'Fix printer', priority: 'normal', status: 'open', assignee: null }

const AT = '2026-01-01T00:00:00.000Z'

export function createdRecord(draftId: string, requestId: string, branchEventId: string, values: Fields = BASE_VALUES): DraftRecord {
  return { kind: 'created', draftId, requestId, branchEventId, values, actor: 'Alice', at: AT }
}

export function editedRecord(draftId: string, changes: Changes): DraftRecord {
  return { kind: 'edited', draftId, changes, actor: 'Bob', at: AT }
}

export function mergedRecord(draftId: string, eventId: string | null): DraftRecord {
  return { kind: 'merged', draftId, eventId, actor: 'Alice', at: AT }
}
