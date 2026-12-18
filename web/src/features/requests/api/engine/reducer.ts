import type { Event, Request } from '../schemas'

// web's own copy of the history reducer. Events are in seq order, so Map insertion
// order is creation seq order.
export function reduce(events: readonly Event[]): Request[] {
  const requests = new Map<string, Request>()
  for (const event of events) {
    if (event.type === 'request.created') {
      requests.set(event.requestId, { id: event.requestId, ...event.changes })
    } else {
      const current = requests.get(event.requestId)
      if (!current) {
        throw new Error(`Event seq ${event.seq} refers to a request with no earlier request.created event`)
      }
      requests.set(event.requestId, { ...current, ...event.changes })
    }
  }
  return [...requests.values()]
}
