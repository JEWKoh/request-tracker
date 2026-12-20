import { describe, expect, it } from 'vitest'
import type { Fields } from '../src/domain/draft.js'
import { planMerge } from '../src/domain/merge.js'

const base: Fields = { title: 'Fix printer', priority: 'normal', status: 'open', assignee: null }

describe('planMerge without conflicts', () => {
  it('T-5.21 puts only the fields changed on the draft into changes, and keeps the live value of a field changed only on the live request', () => {
    const mine: Fields = { ...base, title: 'Fix the printer', assignee: 'Dana' }
    const theirs: Fields = { ...base, priority: 'high' }

    expect(planMerge(base, mine, theirs)).toEqual({ changes: { title: 'Fix the printer', assignee: 'Dana' }, conflicts: [] })
  })

  it.each([
    ['title', { title: 'Fix the printer' }],
    ['priority', { priority: 'high' }],
    ['status', { status: 'done' }],
    ['assignee', { assignee: 'Dana' }],
  ] as const)('T-5.21 takes the draft value of %s when only the draft changed it', (_field, change) => {
    expect(planMerge(base, { ...base, ...change }, base)).toEqual({ changes: change, conflicts: [] })
  })

  it('T-5.21 puts nothing into changes when neither side changed a field', () => {
    expect(planMerge(base, base, base)).toEqual({ changes: {}, conflicts: [] })
  })

  it('T-5.22 returns empty changes and no conflicts when the draft changed nothing, whatever the live request did', () => {
    const theirs: Fields = { title: 'Renamed', priority: 'high', status: 'done', assignee: 'Dana' }

    expect(planMerge(base, base, theirs)).toEqual({ changes: {}, conflicts: [] })
  })

  it('T-5.23 does not count a field that the draft set back to its base value as changed, so a live change to it is kept without a conflict', () => {
    const mine: Fields = { ...base, status: 'done' }
    const theirs: Fields = { ...base, priority: 'high' }

    expect(planMerge(base, mine, theirs)).toEqual({ changes: { status: 'done' }, conflicts: [] })
  })
})
