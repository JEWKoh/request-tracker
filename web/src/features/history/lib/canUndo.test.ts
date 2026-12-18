import { describe, expect, it } from 'vitest'
import { created, REQUEST_A, undone, updated } from '../../requests/testing'
import { canUndo } from './canUndo'

describe('canUndo', () => {
  it('T-1.80 is false for only a create, true for a create and an update, and false for an update and its undo', () => {
    const create = created(1, REQUEST_A, 'Fix login')
    const update = updated(2, REQUEST_A, { priority: 'high' })
    const undo = undone(3, REQUEST_A, 2, { priority: 'normal' })

    expect(canUndo([create])).toBe(false)
    expect(canUndo([create, update])).toBe(true)
    expect(canUndo([create, update, undo])).toBe(false)
  })
})
