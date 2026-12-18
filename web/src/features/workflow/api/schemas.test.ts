import { describe, expect, it } from 'vitest'
import { REQUEST_A } from '../../requests/testing'
import { run } from '../testing'
import { runListSchema } from './schemas'

describe('runListSchema', () => {
  it('T-3.97 accepts a valid list, in every status, and an empty list', () => {
    const runs = [
      run(1, REQUEST_A, 'pending'),
      run(2, REQUEST_A, 'running'),
      run(3, REQUEST_A, 'succeeded', 3),
      run(4, REQUEST_A, 'failed', 3),
    ]

    expect(runListSchema.safeParse(runs).success).toBe(true)
    expect(runListSchema.safeParse([]).success).toBe(true)
  })

  it.each([
    ['an unknown field', { ...run(1, REQUEST_A, 'pending'), token: 'x' }],
    ['a missing field', { ...run(1, REQUEST_A, 'pending'), attempts: undefined }],
    ['an unknown status', { ...run(1, REQUEST_A, 'pending'), status: 'cancelled' }],
    ['attempts 4', { ...run(1, REQUEST_A, 'running'), attempts: 4 }],
    ['negative attempts', { ...run(1, REQUEST_A, 'running'), attempts: -1 }],
    ['fractional attempts', { ...run(1, REQUEST_A, 'running'), attempts: 1.5 }],
    ['a non-UUID id', { ...run(1, REQUEST_A, 'pending'), id: 'run-1' }],
    ['a non-UUID event id', { ...run(1, REQUEST_A, 'pending'), eventId: 'event-1' }],
    ['a non-UUID request id', { ...run(1, REQUEST_A, 'pending'), requestId: 'request-1' }],
  ])('T-3.97 rejects a list with %s', (_name, bad) => {
    expect(runListSchema.safeParse([bad]).success).toBe(false)
  })

  it.each([
    ['an object', { runs: [] }],
    ['null', null],
    ['a string', 'runs'],
  ])('T-3.97 rejects %s instead of a list', (_name, bad) => {
    expect(runListSchema.safeParse(bad).success).toBe(false)
  })
})
