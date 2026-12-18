import { describe, expect, it } from 'vitest'
import { reduce } from '../src/domain/reducer.js'
import { created, eventId, REQUEST_A, REQUEST_B, undone, updated } from './events.js'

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

  it('T-1.7 applies the changes of request.undone', () => {
    const requests = reduce([
      created(1, REQUEST_A, 'Fix printer'),
      updated(2, REQUEST_A, { priority: 'high', assignee: 'Bob' }),
      undone(3, REQUEST_A, eventId(2), { priority: 'normal', assignee: null }),
    ])
    expect(requests).toEqual([
      { id: REQUEST_A, title: 'Fix printer', priority: 'normal', status: 'open', assignee: null },
    ])
  })

  it('T-1.100 throws an error naming the seq of an update to a request with no earlier create', () => {
    const events = [created(1, REQUEST_A, 'Fix printer'), updated(2, REQUEST_B, { priority: 'high' })]

    expect(() => reduce(events)).toThrow(/seq 2\b/)
  })

  it('T-1.101 throws an error naming the seq of an undo for a request with no earlier create', () => {
    const events = [
      created(1, REQUEST_A, 'Fix printer'),
      undone(2, REQUEST_B, eventId(1), { priority: 'normal' }),
    ]

    expect(() => reduce(events)).toThrow(/seq 2\b/)
  })
})
