import type { Event, ListRequestsResponse } from '../schemas'
import { reduce } from './reducer'

// An in-memory copy of the Part 1 history behavior. The test fake and DemoClient use it.
export type Engine = {
  list(): ListRequestsResponse
}

export function createEngine(options: { events?: readonly Event[] } = {}): Engine {
  const events: Event[] = [...(options.events ?? [])]

  return {
    list: () => ({ requests: reduce(events), lastSeq: events.at(-1)?.seq ?? 0 }),
  }
}
