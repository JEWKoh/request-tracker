import type { Event, Request } from './types.js'

// Events are in seq order, so Map insertion order is creation seq order.
export function reduce(events: readonly Event[]): Request[] {
  const requests = new Map<string, Request>()
  for (const event of events) {
    if (event.type === 'request.created') {
      // A request.created event has all four fields in changes (SPEC.md section 5).
      requests.set(event.requestId, { id: event.requestId, ...event.changes } as Request)
    } else {
      // request.updated and request.undone both merge their changes.
      const current = requests.get(event.requestId)
      if (!current) {
        throw new Error(`Event seq ${event.seq} refers to a request with no earlier request.created event`)
      }
      requests.set(event.requestId, { ...current, ...event.changes })
    }
  }
  return [...requests.values()]
}
