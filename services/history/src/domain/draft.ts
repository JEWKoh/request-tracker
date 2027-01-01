import { reduce } from './reducer.js'
import type { Changes, Event, Request, UserActor } from './types.js'

// The four fields of a request that a user can edit.
export type Fields = Omit<Request, 'id'>

// A field that both the draft (mine) and the live request (theirs) changed, to different values.
export type Conflict = { field: keyof Fields; mine: Fields[keyof Fields]; theirs: Fields[keyof Fields] }

// The user's choice for one conflicting field: the draft's value (mine) or the live request's value (theirs).
export type Resolutions = Partial<Record<keyof Fields, 'mine' | 'theirs'>>

export type Draft = {
  id: string
  requestId: string
  branchEventId: string
  values: Fields
  merged: boolean
}

// The lines of drafts.jsonl. These are not events: they have no seq, and they are never sent to realtime.
export type DraftRecord =
  | { kind: 'created'; draftId: string; requestId: string; branchEventId: string; values: Fields; actor: UserActor; at: string }
  | { kind: 'edited'; draftId: string; changes: Changes; actor: UserActor; at: string }
  | { kind: 'merged'; draftId: string; eventId: string | null; actor: UserActor; at: string }

// The values a request had immediately after the branch event, or null when the event is unknown
// or belongs to another request.
export function fieldsAt(events: readonly Event[], requestId: string, eventId: string): Fields | null {
  const branch = events.find((event) => event.id === eventId && event.requestId === requestId)
  if (!branch) return null
  const request = reduce(events.filter((event) => event.seq <= branch.seq)).find((r) => r.id === requestId)
  if (!request) return null
  const { id: _id, ...fields } = request
  return fields
}

// Builds each draft from its records, in file order. The drafts are in the order they were created.
export function foldDrafts(records: readonly DraftRecord[]): Draft[] {
  const drafts = new Map<string, Draft>()
  for (const record of records) {
    if (record.kind === 'created') {
      drafts.set(record.draftId, {
        id: record.draftId,
        requestId: record.requestId,
        branchEventId: record.branchEventId,
        values: record.values,
        merged: false,
      })
      continue
    }
    const draft = drafts.get(record.draftId)
    if (!draft) throw new Error(`A ${record.kind} record refers to a draft that was never created.`)
    drafts.set(record.draftId, record.kind === 'edited' ? { ...draft, values: { ...draft.values, ...record.changes } } : { ...draft, merged: true })
  }
  return [...drafts.values()]
}

// Events are never deleted, so a draft whose request or branch event is missing from the event log means a damaged file.
// The events are indexed by id once, so the check is linear in events plus drafts.
export function assertDraftsMatchLog(drafts: readonly Draft[], events: readonly Event[]): void {
  const requestOf = new Map<string, string>()
  for (const event of events) requestOf.set(event.id, event.requestId)
  for (const draft of drafts) {
    if (requestOf.get(draft.branchEventId) !== draft.requestId) {
      throw new Error(`Draft ${draft.id} refers to a request or an event that is not in the event log.`)
    }
  }
}
