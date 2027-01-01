import { buildUndo } from '../domain/buildUndo.js'
import { ForbiddenError, NoOpChangeError, NothingToUndoError, NotFoundError, PreconditionFailedError } from '../domain/errors.js'
import { reduce } from '../domain/reducer.js'
import type { Actor, Changes, Event, Priority, Request, UserActor } from '../domain/types.js'
import type { EventReader, EventWriter } from '../repositories/EventStore.js'
import type { EventPublisher } from './EventPublisher.js'

export interface Clock {
  now(): Date
}

// Takes each new request.created event for delivery to workflow. It returns at once.
export interface OutboxQueue {
  enqueue(event: Event): void
}

// The only way DraftService writes to the event log. The callback gets the one append that a draft needs.
export interface DraftWrites {
  // Runs one write after every earlier write.
  exclusive<T>(write: (appendUpdate: (requestId: string, actor: UserActor, changes: Changes) => Promise<Event>) => Promise<T>): Promise<T>
}

export class TrackerService implements DraftWrites {
  // Every write waits for the one before it, so no two writes share a seq.
  private writeQueue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly store: EventReader & EventWriter,
    private readonly clock: Clock,
    private readonly newId: () => string,
    private readonly publisher: EventPublisher,
    private readonly outbox: OutboxQueue,
  ) {}

  listRequests(): { requests: Request[]; lastSeq: number } {
    const events = this.store.readAll()
    return { requests: reduce(events), lastSeq: events.at(-1)?.seq ?? 0 }
  }

  createRequest(input: { title: string; priority?: Priority; actor: UserActor }): Promise<Event> {
    return this.runExclusive(() =>
      this.append(this.newId(), 'request.created', input.actor, {
        title: input.title,
        priority: input.priority ?? 'normal',
        status: 'open',
        assignee: null,
      }),
    )
  }

  updateRequest(requestId: string, input: { actor: UserActor; changes: Changes }): Promise<Event> {
    return this.runExclusive(async () => {
      const current = this.findRequest(requestId)
      rejectNoOp(current, input.changes)
      return this.append(requestId, 'request.updated', input.actor, input.changes)
    })
  }

  // The only write the workflow token permits: assignee to on-call on a high priority, unassigned
  // request. The checks run in this order: lookup (404), permission (403), precondition (409), no-op.
  updateAsWorkflow(requestId: string, changes: Changes): Promise<Event> {
    return this.runExclusive(async () => {
      const current = this.findRequest(requestId)
      const fields = Object.keys(changes)
      if (fields.length !== 1 || fields[0] !== 'assignee' || changes.assignee !== 'on-call') throw new ForbiddenError()
      if (current.priority !== 'high' || current.assignee !== null) throw new PreconditionFailedError()
      // After the precondition this cannot fail. It stays so the order of the checks is explicit.
      rejectNoOp(current, changes)
      return this.append(requestId, 'request.updated', 'workflow', changes)
    })
  }

  listEvents(requestId: string): Event[] {
    const events = this.store.readAll().filter((event) => event.requestId === requestId)
    if (events.length === 0) throw new NotFoundError()
    return events
  }

  undo(requestId: string, actor: UserActor): Promise<Event> {
    return this.runExclusive(async () => {
      this.findRequest(requestId)
      const plan = buildUndo(this.store.readAll(), requestId)
      if (!plan) throw new NothingToUndoError()
      return this.append(requestId, 'request.undone', actor, plan.changes, plan.target.id)
    })
  }

  private findRequest(requestId: string): Request {
    const request = reduce(this.store.readAll()).find((r) => r.id === requestId)
    if (!request) throw new NotFoundError()
    return request
  }

  exclusive<T>(write: (appendUpdate: (requestId: string, actor: UserActor, changes: Changes) => Promise<Event>) => Promise<T>): Promise<T> {
    return this.runExclusive(() => write((requestId, actor, changes) => this.append(requestId, 'request.updated', actor, changes)))
  }

  private runExclusive<T>(write: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(write)
    this.writeQueue = result.catch(() => undefined)
    return result
  }

  private async append(
    requestId: string,
    type: Event['type'],
    actor: Actor,
    changes: Changes,
    undoes?: string,
  ): Promise<Event> {
    const event: Event = {
      id: this.newId(),
      seq: (this.store.readAll().at(-1)?.seq ?? 0) + 1,
      requestId,
      type,
      actor,
      at: this.clock.now().toISOString(),
      changes,
      ...(undoes === undefined ? {} : { undoes }),
    }
    await this.store.append(event)
    // Only a persisted event is published. This starts the publish and does not wait for it.
    this.publisher.publish(event)
    // The outbox delivers new requests to workflow later, so the response never waits for it.
    if (event.type === 'request.created') this.outbox.enqueue(event)
    return event
  }
}

function rejectNoOp(current: Request, changes: Changes): void {
  const entries = Object.entries(changes) as [keyof Changes, unknown][]
  if (entries.every(([field, value]) => current[field] === value)) throw new NoOpChangeError()
}
