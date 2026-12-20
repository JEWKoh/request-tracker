import { describe, expect, it } from 'vitest'
import { fieldsAt, foldDrafts } from '../src/domain/draft.js'
import { BASE_VALUES, createdRecord, DRAFT_1, DRAFT_2, editedRecord, mergedRecord } from './draftRecords.js'
import { created, eventId, REQUEST_A, REQUEST_B, undone, updated } from './events.js'

// Request A and request B are interleaved, so a lookup that ignores the request would give the wrong values.
const events = [
  created(1, REQUEST_A, 'Fix printer'),
  created(2, REQUEST_B, 'Order desks'),
  updated(3, REQUEST_A, { priority: 'high', title: 'Fix the printer' }),
  updated(4, REQUEST_B, { status: 'done' }),
  undone(5, REQUEST_A, eventId(3), { priority: 'normal', title: 'Fix printer' }),
]

describe('fieldsAt', () => {
  it.each([
    ['a created event', 1, { title: 'Fix printer', priority: 'normal', status: 'open', assignee: null }],
    ['an updated event', 3, { title: 'Fix the printer', priority: 'high', status: 'open', assignee: null }],
    ['an undone event', 5, { title: 'Fix printer', priority: 'normal', status: 'open', assignee: null }],
  ])('T-5.1 returns the values right after %s', (_name, seq, expected) => {
    expect(fieldsAt(events, REQUEST_A, eventId(seq))).toEqual(expected)
  })

  it('T-5.1 does not return the id of the request', () => {
    expect(Object.keys(fieldsAt(events, REQUEST_A, eventId(1)) ?? {}).sort()).toEqual(['assignee', 'priority', 'status', 'title'])
  })

  it.each([
    ['an event of another request', REQUEST_A, eventId(2)],
    ['an unknown event id', REQUEST_A, eventId(99)],
    ['an unknown request id', '00000000-0000-4000-8000-0000000000ff', eventId(1)],
  ])('T-5.2 returns null for %s', (_name, requestId, branchEventId) => {
    expect(fieldsAt(events, requestId, branchEventId)).toBeNull()
  })
})

describe('foldDrafts', () => {
  it('T-5.3 builds one draft from a created, two edited and a merged record', () => {
    const records = [
      createdRecord(DRAFT_1, REQUEST_A, eventId(1)),
      editedRecord(DRAFT_1, { priority: 'high' }),
      editedRecord(DRAFT_1, { status: 'done', assignee: 'Dana' }),
      mergedRecord(DRAFT_1, eventId(6)),
    ]

    expect(foldDrafts(records)).toEqual([
      {
        id: DRAFT_1,
        requestId: REQUEST_A,
        branchEventId: eventId(1),
        values: { title: 'Fix printer', priority: 'high', status: 'done', assignee: 'Dana' },
        merged: true,
      },
    ])
  })

  it('T-5.3 keeps the records of two drafts apart, in the order they were created', () => {
    const records = [
      createdRecord(DRAFT_1, REQUEST_A, eventId(1)),
      createdRecord(DRAFT_2, REQUEST_B, eventId(2), { ...BASE_VALUES, title: 'Order desks' }),
      editedRecord(DRAFT_2, { status: 'in_progress' }),
      editedRecord(DRAFT_1, { priority: 'low' }),
    ]

    expect(foldDrafts(records)).toEqual([
      { id: DRAFT_1, requestId: REQUEST_A, branchEventId: eventId(1), values: { ...BASE_VALUES, priority: 'low' }, merged: false },
      {
        id: DRAFT_2,
        requestId: REQUEST_B,
        branchEventId: eventId(2),
        values: { ...BASE_VALUES, title: 'Order desks', status: 'in_progress' },
        merged: false,
      },
    ])
  })

  it('T-5.3 returns no drafts for no records', () => {
    expect(foldDrafts([])).toEqual([])
  })

  it('T-5.3 throws for an edited or merged record whose draft was never created', () => {
    expect(() => foldDrafts([editedRecord(DRAFT_1, { priority: 'high' })])).toThrow()
    expect(() => foldDrafts([mergedRecord(DRAFT_1, null)])).toThrow()
  })
})
