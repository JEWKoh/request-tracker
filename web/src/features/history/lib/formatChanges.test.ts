import { describe, expect, it } from 'vitest'
import { formatChanges } from './formatChanges'

describe('formatChanges', () => {
  it('T-1.79 formats a priority and a null assignee as "priority: High, assignee: Unassigned"', () => {
    expect(formatChanges({ priority: 'high', assignee: null })).toBe('priority: High, assignee: Unassigned')
  })
})
