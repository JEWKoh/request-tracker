import { describe, expect, it } from 'vitest'
import type { ListRequestsResponse } from '../../requests/api/schemas'
import { created, REQUEST_A, REQUEST_B, undone, updated } from '../../requests/testing'
import { applyEvent } from './applyEvent'

const LIST: ListRequestsResponse = {
  requests: [{ id: REQUEST_A, title: 'Fix login', priority: 'normal', status: 'open', assignee: null }],
  lastSeq: 1,
}

describe('applyEvent', () => {
  it('T-2.47 appends a created request and sets lastSeq to the event seq', () => {
    const result = applyEvent(LIST, created(2, REQUEST_B, 'Add export'))

    expect(result).toEqual({
      requests: [
        { id: REQUEST_A, title: 'Fix login', priority: 'normal', status: 'open', assignee: null },
        { id: REQUEST_B, title: 'Add export', priority: 'normal', status: 'open', assignee: null },
      ],
      lastSeq: 2,
    })
  })

  it('T-2.47 changes only the given fields for an updated event', () => {
    const result = applyEvent(LIST, updated(2, REQUEST_A, { priority: 'high', assignee: 'on-call' }))

    expect(result).toEqual({
      requests: [{ id: REQUEST_A, title: 'Fix login', priority: 'high', status: 'open', assignee: 'on-call' }],
      lastSeq: 2,
    })
  })

  it('T-2.47 applies the changes of an undone event', () => {
    const result = applyEvent(LIST, undone(2, REQUEST_A, 1, { priority: 'low', assignee: null }))

    expect(result?.requests[0]).toEqual({ id: REQUEST_A, title: 'Fix login', priority: 'low', status: 'open', assignee: null })
    expect(result?.lastSeq).toBe(2)
  })

  it('T-2.47 does not mutate the input list', () => {
    const before = structuredClone(LIST)

    applyEvent(LIST, updated(2, REQUEST_A, { status: 'done' }))
    applyEvent(LIST, created(2, REQUEST_B, 'Add export'))

    expect(LIST).toEqual(before)
  })

  it('T-2.47 leaves other requests as they were', () => {
    const list: ListRequestsResponse = {
      requests: [...LIST.requests, { id: REQUEST_B, title: 'Add export', priority: 'low', status: 'done', assignee: 'Bob' }],
      lastSeq: 2,
    }

    const result = applyEvent(list, updated(3, REQUEST_A, { status: 'done' }))

    expect(result?.requests[1]).toEqual(list.requests[1])
  })

  it('T-2.48 returns null for an update to an unknown id', () => {
    expect(applyEvent(LIST, updated(2, REQUEST_B, { status: 'done' }))).toBeNull()
  })

  it('T-2.48 returns null for an undo of an unknown id', () => {
    expect(applyEvent(LIST, undone(2, REQUEST_B, 1, { status: 'open' }))).toBeNull()
  })

  it('T-2.48 returns null for a create of an id that already exists', () => {
    expect(applyEvent(LIST, created(2, REQUEST_A, 'Again'))).toBeNull()
  })
})
