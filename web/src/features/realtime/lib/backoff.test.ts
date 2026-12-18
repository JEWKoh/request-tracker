import { describe, expect, it } from 'vitest'
import { backoff } from './backoff'

const NEARLY_ONE = 1 - Number.EPSILON

describe('backoff', () => {
  it.each([
    [0, 1000],
    [1, 2000],
    [2, 4000],
    [3, 8000],
    [4, 16_000],
    [5, 30_000],
    [6, 30_000],
    [10, 30_000],
  ])('T-2.55 waits between half the cap and the cap at attempt %i, where the cap is %i ms', (attempt, cap) => {
    expect(backoff(attempt, () => 0)).toBe(cap * 0.5)
    expect(backoff(attempt, () => 0.5)).toBe(cap * 0.75)
    expect(backoff(attempt, () => NEARLY_ONE)).toBeGreaterThan(cap * 0.99)
    expect(backoff(attempt, () => NEARLY_ONE)).toBeLessThanOrEqual(cap)
  })

  it('T-2.55 never waits more than 30 000 ms, even for a very large attempt count', () => {
    for (const attempt of [11, 50, 1000, 100_000]) {
      expect(backoff(attempt, () => NEARLY_ONE)).toBeLessThanOrEqual(30_000)
    }
  })
})
