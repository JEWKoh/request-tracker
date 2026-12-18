import { describe, expect, it } from 'vitest'
import { buildUndo } from '../src/domain/buildUndo.js'
import { created, eventId, REQUEST_A, REQUEST_B, undone, updated } from './events.js'

describe('buildUndo', () => {
  it('T-1.8 targets a single priority update and restores the earlier priority', () => {
    const update = updated(2, REQUEST_A, { priority: 'high' })
    const events = [created(1, REQUEST_A, 'Fix printer'), update]

    expect(buildUndo(events, REQUEST_A)).toEqual({ target: update, changes: { priority: 'normal' } })
  })

  it('T-1.9 restores both fields of an update that changed two fields', () => {
    const update = updated(3, REQUEST_A, { status: 'done', assignee: 'Alice' })
    const events = [
      created(1, REQUEST_A, 'Fix printer'),
      updated(2, REQUEST_A, { assignee: 'Bob' }),
      update,
    ]

    expect(buildUndo(events, REQUEST_A)).toEqual({
      target: update,
      changes: { status: 'open', assignee: 'Bob' },
    })
  })

  it('T-1.10 returns nothing to undo when the request only has a create', () => {
    expect(buildUndo([created(1, REQUEST_A, 'Fix printer')], REQUEST_A)).toBeNull()
  })

  it('T-1.11 returns nothing to undo when only another request has updates', () => {
    const events = [
      created(1, REQUEST_A, 'Fix printer'),
      created(2, REQUEST_B, 'Order chairs'),
      updated(3, REQUEST_B, { priority: 'low' }),
    ]

    expect(buildUndo(events, REQUEST_A)).toBeNull()
  })

  it('T-1.12 makes two undos in a row reverse the last two updates, most recent first', () => {
    const u1 = updated(2, REQUEST_A, { priority: 'high' })
    const u2 = updated(3, REQUEST_A, { priority: 'low', status: 'in_progress' })
    const events = [created(1, REQUEST_A, 'Fix printer'), u1, u2]

    const first = buildUndo(events, REQUEST_A)
    expect(first).toEqual({ target: u2, changes: { priority: 'high', status: 'open' } })

    events.push(undone(4, REQUEST_A, u2.id, first!.changes))
    expect(buildUndo(events, REQUEST_A)).toEqual({ target: u1, changes: { priority: 'normal' } })
  })

  it('T-1.13 returns nothing to undo when every update is already undone', () => {
    const events = [
      created(1, REQUEST_A, 'Fix printer'),
      updated(2, REQUEST_A, { priority: 'high' }),
      updated(3, REQUEST_A, { assignee: 'Bob' }),
      undone(4, REQUEST_A, eventId(3), { assignee: null }),
      undone(5, REQUEST_A, eventId(2), { priority: 'normal' }),
    ]

    expect(buildUndo(events, REQUEST_A)).toBeNull()
  })

  it('T-1.14 targets the last update even when another actor made it', () => {
    const byBob = updated(3, REQUEST_A, { status: 'done' }, 'Bob')
    const events = [
      created(1, REQUEST_A, 'Fix printer', 'Alice'),
      updated(2, REQUEST_A, { priority: 'high' }, 'Alice'),
      byBob,
    ]

    expect(buildUndo(events, REQUEST_A)?.target).toBe(byBob)
  })

  it('T-1.15 targets a new update after an undo and never targets the undone update again', () => {
    const u1 = updated(2, REQUEST_A, { priority: 'high' })
    const u2 = updated(4, REQUEST_A, { title: 'Fix the printer' })
    const events = [
      created(1, REQUEST_A, 'Fix printer'),
      u1,
      undone(3, REQUEST_A, u1.id, { priority: 'normal' }),
      u2,
    ]

    expect(buildUndo(events, REQUEST_A)).toEqual({ target: u2, changes: { title: 'Fix printer' } })

    events.push(undone(5, REQUEST_A, u2.id, { title: 'Fix printer' }))
    expect(buildUndo(events, REQUEST_A)).toBeNull()
  })

  it('T-1.102 throws an error naming the seq of an update to a request with no earlier create', () => {
    const events = [created(1, REQUEST_A, 'Fix printer'), updated(2, REQUEST_B, { priority: 'high' })]

    expect(() => buildUndo(events, REQUEST_B)).toThrow(/seq 2\b/)
  })
})
