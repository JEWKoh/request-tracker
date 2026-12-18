import { describe, expect, it } from 'vitest'
import { reduce } from '../src/domain/reducer.js'

describe('reducer', () => {
  it('T-1.2 returns no requests for an empty log', () => {
    expect(reduce([])).toEqual([])
  })
})
