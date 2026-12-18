import type { Event } from '../api/schemas'

// Event builders for tests. Each event's id and timestamp are derived from its seq.

export const REQUEST_A = '00000000-0000-4000-8000-00000000000a'
export const REQUEST_B = '00000000-0000-4000-8000-00000000000b'

type Changes = Extract<Event, { type: 'request.updated' }>['changes']
type Actor = Event['actor']

function base(seq: number, requestId: string, actor: Actor) {
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    seq,
    requestId,
    actor,
    at: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(),
  }
}

export function created(seq: number, requestId: string, title: string, actor: Actor = 'Alice'): Event {
  return {
    ...base(seq, requestId, actor),
    type: 'request.created',
    changes: { title, priority: 'normal', status: 'open', assignee: null },
  }
}

export function updated(seq: number, requestId: string, changes: Changes, actor: Actor = 'Bob'): Event {
  return { ...base(seq, requestId, actor), type: 'request.updated', changes }
}
