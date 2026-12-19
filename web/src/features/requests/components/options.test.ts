import { describe, expect, it } from 'vitest'
import { assigneeOptions } from './options'

describe('assigneeOptions', () => {
  it('T-4a.8 lists Unassigned (null), Alice, Bob, Carol, Dan, Erin and on-call, in that order', () => {
    expect(assigneeOptions.map((option) => option.value)).toEqual([null, 'Alice', 'Bob', 'Carol', 'Dan', 'Erin', 'on-call'])
  })

  it('T-4a.9 has at most 5 names besides Unassigned and on-call', () => {
    const names = assigneeOptions.filter((option) => option.value !== null && option.value !== 'on-call')
    expect(names.length).toBeLessThanOrEqual(5)
  })

  it('T-4a.10 has on-call and an Unassigned entry with value null', () => {
    expect(assigneeOptions).toContainEqual({ value: 'on-call', label: 'on-call' })
    expect(assigneeOptions).toContainEqual({ value: null, label: 'Unassigned' })
  })
})
