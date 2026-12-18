import { reduce } from '../domain/reducer.js'
import type { Changes, Event, Priority, Request, UserActor } from '../domain/types.js'
import type { EventReader, EventWriter } from '../repositories/EventStore.js'

export interface Clock {
  now(): Date
}

export class TrackerService {
  // Every write waits for the one before it, so no two writes share a seq.
  private writeQueue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly store: EventReader & EventWriter,
    private readonly clock: Clock,
    private readonly newId: () => string,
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
    return this.runExclusive(() => this.append(requestId, 'request.updated', input.actor, input.changes))
  }

  listEvents(requestId: string): Event[] {
    return this.store.readAll().filter((event) => event.requestId === requestId)
  }

  private runExclusive<T>(write: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(write)
    this.writeQueue = result.catch(() => undefined)
    return result
  }

  private async append(requestId: string, type: Event['type'], actor: UserActor, changes: Changes): Promise<Event> {
    const event: Event = {
      id: this.newId(),
      seq: (this.store.readAll().at(-1)?.seq ?? 0) + 1,
      requestId,
      type,
      actor,
      at: this.clock.now().toISOString(),
      changes,
    }
    await this.store.append(event)
    return event
  }
}
