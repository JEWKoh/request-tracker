// Builders for events used in tests. Each event's id and timestamp are derived from its seq.

export const REQUEST_A = '00000000-0000-4000-8000-00000000000a'

export function eventId(seq: number): string {
  return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`
}

export function createdEvent(seq: number, requestId: string = REQUEST_A) {
  return {
    id: eventId(seq),
    seq,
    requestId,
    type: 'request.created',
    actor: 'Alice',
    at: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(),
    changes: { title: `Request ${seq}`, priority: 'normal', status: 'open', assignee: null },
  }
}
