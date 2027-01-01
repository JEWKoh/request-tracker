// The one place that writes the events query key. It lives in shared because both the history and
// the requests features use it, and history already imports requests.
// Without an id it matches the events of every request.
export const eventsQueryKey = (requestId?: string) => (requestId === undefined ? (['events'] as const) : (['events', requestId] as const))
