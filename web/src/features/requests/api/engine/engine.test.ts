import { describe, expect, it } from 'vitest'
import { created, REQUEST_A, REQUEST_B, updated } from '../../testing/events'
import { createEngine } from './engine'

const NOW = new Date('2026-02-03T04:05:06.000Z')

describe('engine.assignOnCall', () => {
  it('T-3.107 appends a request.updated by workflow that sets the assignee to on-call, for a high priority unassigned request', () => {
    const engine = createEngine({
      events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' })],
      now: () => NOW,
      newId: () => '00000000-0000-4000-8000-0000000000aa',
    })

    const outcome = engine.assignOnCall(REQUEST_A)

    expect(outcome).toEqual({
      ok: true,
      value: {
        id: '00000000-0000-4000-8000-0000000000aa',
        seq: 3,
        requestId: REQUEST_A,
        type: 'request.updated',
        actor: 'workflow',
        at: NOW.toISOString(),
        changes: { assignee: 'on-call' },
      },
    })
    expect(engine.events()).toHaveLength(3)
    expect(engine.list().requests[0]).toMatchObject({ id: REQUEST_A, priority: 'high', assignee: 'on-call' })
    expect(engine.list().lastSeq).toBe(3)
  })

  it('T-3.108 returns 409 precondition_failed and appends nothing for a request that is not high priority', () => {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })

    expect(engine.assignOnCall(REQUEST_A)).toMatchObject({ ok: false, error: { status: 409, code: 'precondition_failed' } })
    expect(engine.events()).toHaveLength(1)
  })

  it('T-3.108 returns 409 precondition_failed and appends nothing for a request that is already assigned', () => {
    const engine = createEngine({
      events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high', assignee: 'Bob' })],
    })

    expect(engine.assignOnCall(REQUEST_A)).toMatchObject({ ok: false, error: { status: 409, code: 'precondition_failed' } })
    expect(engine.events()).toHaveLength(2)
  })

  it('T-3.108 returns 409 for a request that is already assigned to on-call, so a repeat changes nothing', () => {
    const engine = createEngine({
      events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' })],
    })
    expect(engine.assignOnCall(REQUEST_A).ok).toBe(true)

    expect(engine.assignOnCall(REQUEST_A)).toMatchObject({ ok: false, error: { status: 409 } })
    expect(engine.events()).toHaveLength(3)
  })

  it.each([
    ['an unknown id', REQUEST_B],
    ['an id that is not a UUID', 'not-a-uuid'],
  ])('T-3.108 returns 404 not_found and appends nothing for %s', (_name, id) => {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })

    expect(engine.assignOnCall(id)).toMatchObject({ ok: false, error: { status: 404, code: 'not_found' } })
    expect(engine.events()).toHaveLength(1)
  })

  it('T-3.108 uses the current state, so a request edited back to normal priority gets 409', () => {
    const engine = createEngine({
      events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' }), updated(3, REQUEST_A, { priority: 'normal' })],
    })

    expect(engine.assignOnCall(REQUEST_A)).toMatchObject({ ok: false, error: { status: 409 } })
  })
})
