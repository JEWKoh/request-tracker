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

describe('planMerge with conflicts', () => {
  it('T-5.35 reports a field that both sides changed to different values, with the draft value as mine and the live value as theirs, and no changes', () => {
    const mine: Fields = { ...base, assignee: 'Bob' }
    const theirs: Fields = { ...base, assignee: 'on-call' }

    expect(planMerge(base, mine, theirs)).toEqual({ changes: {}, conflicts: [{ field: 'assignee', mine: 'Bob', theirs: 'on-call' }] })
  })

  it('T-5.35 puts nothing into changes while a conflict has no resolution, not even a field only the draft changed', () => {
    const mine: Fields = { ...base, title: 'Fix the printer', assignee: 'Bob' }
    const theirs: Fields = { ...base, assignee: 'on-call' }

    expect(planMerge(base, mine, theirs).changes).toEqual({})
  })

  it('T-5.35 reports a conflict between a value and null', () => {
    const start: Fields = { ...base, assignee: 'Dana' }

    expect(planMerge(start, { ...start, assignee: null }, { ...start, assignee: 'Eli' })).toEqual({
      changes: {},
      conflicts: [{ field: 'assignee', mine: null, theirs: 'Eli' }],
    })
  })

  it.each([
    ['title', { title: 'Same title' }],
    ['priority', { priority: 'high' }],
    ['status', { status: 'done' }],
    ['assignee', { assignee: 'Dana' }],
  ] as const)('T-5.36 does not report %s when both sides changed it to the same value, and leaves it out of changes', (_field, change) => {
    expect(planMerge(base, { ...base, ...change }, { ...base, ...change })).toEqual({ changes: {}, conflicts: [] })
  })

  it('T-5.37 takes the draft value for a resolution mine, keeps the live value for theirs, and ignores a resolution for a field that is not conflicting', () => {
    const mine: Fields = { title: 'Mine title', priority: 'low', status: 'open', assignee: 'Dana' }
    const theirs: Fields = { title: 'Their title', priority: 'high', status: 'done', assignee: null }

    // title and priority conflict. status was changed only on the live request. assignee was changed only on the draft.
    const plan = planMerge(base, mine, theirs, { title: 'mine', priority: 'theirs', status: 'mine', assignee: 'theirs' })

    expect(plan).toEqual({ changes: { title: 'Mine title', assignee: 'Dana' }, conflicts: [] })
  })

  it('T-5.37 ignores a resolution for a field that neither side changed', () => {
    expect(planMerge(base, base, base, { title: 'mine', priority: 'theirs' })).toEqual({ changes: {}, conflicts: [] })
  })

  it('T-5.38 returns every conflicting field in field order when only one of two has a resolution, and no changes', () => {
    const mine: Fields = { ...base, priority: 'low', assignee: 'Bob' }
    const theirs: Fields = { ...base, priority: 'high', assignee: 'on-call' }
    const expected = [
      { field: 'priority', mine: 'low', theirs: 'high' },
      { field: 'assignee', mine: 'Bob', theirs: 'on-call' },
    ]

    expect(planMerge(base, mine, theirs, { assignee: 'mine' })).toEqual({ changes: {}, conflicts: expected })
    expect(planMerge(base, mine, theirs, { priority: 'theirs' })).toEqual({ changes: {}, conflicts: expected })
    expect(planMerge(base, mine, theirs)).toEqual({ changes: {}, conflicts: expected })
  })
})
