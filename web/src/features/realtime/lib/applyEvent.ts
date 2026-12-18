import type { Event, ListRequestsResponse } from '../../requests/api/schemas'

// Applies one event to the cached request list, as the history reducer would.
// It returns null when the event does not fit the list, and the caller refetches instead.
export function applyEvent(list: ListRequestsResponse, event: Event): ListRequestsResponse | null {
  const exists = list.requests.some((request) => request.id === event.requestId)

  if (event.type === 'request.created') {
    if (exists) return null
    return { requests: [...list.requests, { id: event.requestId, ...event.changes }], lastSeq: event.seq }
  }

  if (!exists) return null
  return {
    requests: list.requests.map((request) => (request.id === event.requestId ? { ...request, ...event.changes } : request)),
    lastSeq: event.seq,
  }
}
