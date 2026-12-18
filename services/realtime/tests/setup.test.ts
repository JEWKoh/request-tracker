import { describe, expect, it } from 'vitest'

describe('realtime test setup', () => {
  it('T-2.1 runs a trivial test under strict TypeScript', () => {
    const sum: number = 1 + 1
    expect(sum).toBe(2)
  })
})
