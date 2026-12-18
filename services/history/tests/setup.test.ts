import { describe, expect, it } from 'vitest'

describe('history test setup', () => {
  it('T-1.1 runs a trivial test under strict TypeScript', () => {
    const sum: number = 1 + 1
    expect(sum).toBe(2)
  })
})
