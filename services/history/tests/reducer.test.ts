import { describe, expect, it } from 'vitest'
import { reduce } from '../src/domain/reducer.js'
import type { Event } from '../src/domain/types.js'

const REQUEST_A = '00000000-0000-4000-8000-00000000000a'
const REQUEST_B = '00000000-0000-4000-8000-00000000000b'

function created(seq: number, requestId: string, title: string): Event {
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    seq,
    requestId,
    type: 'request.created',
    actor: 'Alice',
    at: `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`,
    changes: { title, priority: 'normal', status: 'open', assignee: null },
  }
}

function updated(seq: number, requestId: string, changes: Event['changes']): Event {
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    seq,
    requestId,
    type: 'request.updated',
    actor: 'Bob',
    at: `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`,
    changes,
  }
}

describe('reducer', () => {
  it('T-1.2 returns no requests for an empty log', () => {
    expect(reduce([])).toEqual([])
  })

  it('T-1.3 applies request.created with id from requestId and fields from changes', () => {
    expect(reduce([created(1, REQUEST_A, 'Fix printer')])).toEqual([
      { id: REQUEST_A, title: 'Fix printer', priority: 'normal', status: 'open', assignee: null },
    ])
  })

  it('T-1.4 returns requests in creation seq order', () => {
    const requests = reduce([created(1, REQUEST_B, 'Second'), created(2, REQUEST_A, 'First')])
    expect(requests.map((r) => r.id)).toEqual([REQUEST_B, REQUEST_A])
  })

  it('T-1.5 applies request.updated, changing only the given field and no other request', () => {
    const requests = reduce([
      created(1, REQUEST_A, 'Fix printer'),
      created(2, REQUEST_B, 'Order chairs'),
      updated(3, REQUEST_A, { priority: 'high' }),
    ])
    expect(requests).toEqual([
      { id: REQUEST_A, title: 'Fix printer', priority: 'high', status: 'open', assignee: null },
      { id: REQUEST_B, title: 'Order chairs', priority: 'normal', status: 'open', assignee: null },
    ])
  })

  it('T-1.6 does not mutate the input array or its events', () => {
    const events = [
      created(1, REQUEST_A, 'Fix printer'),
      updated(2, REQUEST_A, { status: 'in_progress', assignee: 'Bob' }),
    ]
    const before = structuredClone(events)
    for (const event of events) Object.freeze(Object.freeze(event).changes)
    Object.freeze(events)

    const requests = reduce(events)
    requests[0]!.title = 'Changed by caller'

    expect(events).toEqual(before)
    expect(reduce(events)[0]!.title).toBe('Fix printer')
  })
})
