import { type Draft, type Fields, fieldsAt, foldDrafts, type Resolutions } from '../domain/draft.js'
import { DraftConflictError, DraftNotFoundError, MergeConflictError, NoOpChangeError, NotFoundError } from '../domain/errors.js'
import { planMerge } from '../domain/merge.js'
import { reduce } from '../domain/reducer.js'
import type { Changes, Event, UserActor } from '../domain/types.js'
import type { DraftReader, DraftWriter } from '../repositories/DraftStore.js'
import type { EventReader } from '../repositories/EventStore.js'
import type { Clock, TrackerService } from './TrackerService.js'

export type MergeResult = { draft: Draft; event: Event | null }

// Drafts are stored apart from the event log, so none of these writes adds an event or publishes anything.
// Every write runs in the queue of TrackerService, so it cannot interleave with a request write.
export class DraftService {
  constructor(
    private readonly tracker: TrackerService,
    private readonly events: EventReader,
    private readonly store: DraftReader & DraftWriter,
    private readonly clock: Clock,
    private readonly newId: () => string,
  ) {}

  create(requestId: string, input: { actor: UserActor; eventId: string }): Promise<Draft> {
    return this.tracker.runExclusive(async () => {
      const events = this.events.readAll()
      if (!reduce(events).some((request) => request.id === requestId)) throw new NotFoundError()
      const values = fieldsAt(events, requestId, input.eventId)
      if (!values) throw new DraftNotFoundError()
      const draftId = this.newId()
      await this.store.append({
        kind: 'created',
        draftId,
        requestId,
        branchEventId: input.eventId,
        values,
        actor: input.actor,
        at: this.clock.now().toISOString(),
      })
      return this.find(draftId)
    })
  }

  edit(draftId: string, input: { actor: UserActor; changes: Changes }): Promise<Draft> {
    return this.tracker.runExclusive(async () => {
      const draft = this.find(draftId)
      if (draft.merged) throw new DraftConflictError()
      rejectNoOp(draft.values, input.changes)
      await this.store.append({
        kind: 'edited',
        draftId,
        changes: input.changes,
        actor: input.actor,
        at: this.clock.now().toISOString(),
      })
      return this.find(draftId)
    })
  }

  // Writes one request.updated event with the fields that change, unless nothing changes, and then marks the draft
  // merged. The event is written first. If the second write fails, the draft stays unmerged, and a second merge finds
  // that the live request already has the draft's values, applies nothing and marks the draft merged.
  merge(draftId: string, input: { actor: UserActor; resolutions?: Resolutions }): Promise<MergeResult> {
    return this.tracker.runExclusive(async () => {
      const draft = this.find(draftId)
      if (draft.merged) throw new DraftConflictError()
      const events = this.events.readAll()
      const base = fieldsAt(events, draft.requestId, draft.branchEventId)
      const live = reduce(events).find((request) => request.id === draft.requestId)
      // The start checks every draft against the log, and events are never deleted.
      if (!base || !live) throw new Error('A draft refers to a request or an event that is not in the event log.')
      const { id: _id, ...theirs } = live
      // The conflicts are worked out again on every attempt, from the logs, and never taken from the caller.
      const { changes, conflicts } = planMerge(base, draft.values, theirs, input.resolutions)
      if (conflicts.length > 0) throw new MergeConflictError(conflicts)
      const { actor } = input
      const event = Object.keys(changes).length === 0 ? null : await this.tracker.append(draft.requestId, 'request.updated', actor, changes)
      await this.store.append({ kind: 'merged', draftId, eventId: event?.id ?? null, actor, at: this.clock.now().toISOString() })
      return { draft: this.find(draftId), event }
    })
  }

  private find(draftId: string): Draft {
    const draft = foldDrafts(this.store.readAll()).find((d) => d.id === draftId)
    if (!draft) throw new DraftNotFoundError()
    return draft
  }
}

function rejectNoOp(values: Fields, changes: Changes): void {
  const entries = Object.entries(changes) as [keyof Fields, unknown][]
  if (entries.every(([field, value]) => values[field] === value)) throw new NoOpChangeError()
}
