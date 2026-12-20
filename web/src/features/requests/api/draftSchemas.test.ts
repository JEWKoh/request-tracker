import { describe, expect, it } from 'vitest'
import { conflictErrorSchema, conflictSchema, draftSchema, mergeResponseSchema } from './draftSchemas'
import { created, eventId, REQUEST_A } from '../testing/events'

const DRAFT = {
  id: '00000000-0000-4000-8000-d00000000001',
  requestId: REQUEST_A,
  branchEventId: eventId(1),
  values: { title: 'Fix login', priority: 'normal', status: 'open', assignee: null },
  merged: false,
}

const CONFLICT_BODY = {
  error: {
    code: 'conflict',
    message: 'Some fields changed on both sides.',
    conflicts: [{ field: 'assignee', mine: 'Bob', theirs: 'on-call' }],
  },
}

describe('draft schemas', () => {
  it('T-5.44 accepts a draft, a merge response with and without an event, and a conflict error body', () => {
    expect(draftSchema.safeParse(DRAFT).success).toBe(true)
    expect(mergeResponseSchema.safeParse({ draft: { ...DRAFT, merged: true }, event: created(2, REQUEST_A, 'Fix login') }).success).toBe(
      true,
    )
    expect(mergeResponseSchema.safeParse({ draft: { ...DRAFT, merged: true }, event: null }).success).toBe(true)
    expect(conflictErrorSchema.safeParse(CONFLICT_BODY).success).toBe(true)
  })

  it('T-5.44 accepts a conflict for each of the four fields, with a null assignee on either side', () => {
    for (const conflict of [
      { field: 'title', mine: 'A', theirs: 'B' },
      { field: 'priority', mine: 'low', theirs: 'high' },
      { field: 'status', mine: 'open', theirs: 'done' },
      { field: 'assignee', mine: null, theirs: 'Bob' },
      { field: 'assignee', mine: 'Bob', theirs: null },
    ]) {
      expect(conflictSchema.safeParse(conflict).success, JSON.stringify(conflict)).toBe(true)
    }
  })

  it('T-5.44 rejects a draft or a merge response with an unknown field, a missing field or a wrong type', () => {
    expect(draftSchema.safeParse({ ...DRAFT, extra: 1 }).success).toBe(false)
    expect(draftSchema.safeParse({ ...DRAFT, values: { ...DRAFT.values, extra: 1 } }).success).toBe(false)
    expect(draftSchema.safeParse({ ...DRAFT, id: 'not-a-uuid' }).success).toBe(false)
    expect(draftSchema.safeParse({ ...DRAFT, merged: 'no' }).success).toBe(false)
    expect(draftSchema.safeParse({ ...DRAFT, values: { ...DRAFT.values, priority: 'urgent' } }).success).toBe(false)
    expect(mergeResponseSchema.safeParse({ draft: DRAFT }).success).toBe(false)
    expect(mergeResponseSchema.safeParse({ draft: DRAFT, event: null, extra: 1 }).success).toBe(false)
  })

  it('T-5.44 rejects a conflict with an unknown field name, a value of the wrong type, or an unknown key', () => {
    expect(conflictSchema.safeParse({ field: 'id', mine: 'a', theirs: 'b' }).success).toBe(false)
    expect(conflictSchema.safeParse({ field: 'priority', mine: 'urgent', theirs: 'high' }).success).toBe(false)
    expect(conflictSchema.safeParse({ field: 'status', mine: 1, theirs: 'done' }).success).toBe(false)
    expect(conflictSchema.safeParse({ field: 'title', mine: 'A', theirs: 'B', extra: 1 }).success).toBe(false)
    expect(
      conflictErrorSchema.safeParse({ error: { ...CONFLICT_BODY.error, conflicts: [{ field: 'owner', mine: 'a', theirs: 'b' }] } }).success,
    ).toBe(false)
  })

  it('T-5.44 rejects a conflict error body with no conflicts, another code, or an unknown key', () => {
    expect(conflictErrorSchema.safeParse({ error: { ...CONFLICT_BODY.error, conflicts: [] } }).success).toBe(false)
    expect(conflictErrorSchema.safeParse({ error: { ...CONFLICT_BODY.error, code: 'not_found' } }).success).toBe(false)
    expect(conflictErrorSchema.safeParse({ error: { code: 'conflict', message: 'This draft is already merged.' } }).success).toBe(false)
    expect(conflictErrorSchema.safeParse({ ...CONFLICT_BODY, extra: 1 }).success).toBe(false)
  })
})
