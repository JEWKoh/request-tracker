import { type Draft, type Fields, fieldsAt, foldDrafts } from '../domain/draft.js'
import { DraftNotFoundError, NoOpChangeError, NotFoundError } from '../domain/errors.js'
import { reduce } from '../domain/reducer.js'
import type { Changes, UserActor } from '../domain/types.js'
import type { DraftReader, DraftWriter } from '../repositories/DraftStore.js'
import type { EventReader } from '../repositories/EventStore.js'
import type { Clock, TrackerService } from './TrackerService.js'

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
