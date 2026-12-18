import { describe, expect, it } from 'vitest'
import { buildUndo } from '../src/domain/buildUndo.js'
import { created, REQUEST_A, REQUEST_B, updated } from './events.js'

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
})
