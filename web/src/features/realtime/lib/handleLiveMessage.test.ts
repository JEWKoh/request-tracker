import { describe, expect, it } from 'vitest'
import { created, REQUEST_A, updated } from '../../requests/testing'
import { handleLiveMessage } from './handleLiveMessage'

const update = (seq: number) => updated(seq, REQUEST_A, { priority: 'high' })

describe('handleLiveMessage', () => {
  it.each([[undefined], [null], [42], [{ seq: 5 }], [new Uint8Array([1])], ['not json {'], ['']])(
    'T-2.41 returns invalid for data that is not a string or not JSON: %j',
    (data) => {
      expect(handleLiveMessage(data, 4)).toEqual({ kind: 'invalid' })
    },
  )

  it.each([
    ['an unknown field', { ...update(5), extra: true }],
    ['a wrong type', { ...update(5), seq: '5' }],
    ['an unknown type', { ...update(5), type: 'request.deleted' }],
    ['an empty object', {}],
    ['a created event missing a field', { ...created(5, REQUEST_A, 'A'), changes: { title: 'A' } }],
    ['an unknown actor', { ...update(5), actor: 'Carol' }],
    ['a JSON array', [update(5)]],
    ['JSON null', null],
  ])('T-2.42 returns invalid for JSON with %s', (_name, value) => {
    expect(handleLiveMessage(JSON.stringify(value), 4)).toEqual({ kind: 'invalid' })
  })

  it('T-2.43 returns not_ready when the list has not loaded', () => {
    expect(handleLiveMessage(JSON.stringify(update(5)), undefined)).toEqual({ kind: 'not_ready' })
  })

  it('T-2.43 returns invalid, not not_ready, for a bad message when the list has not loaded', () => {
    expect(handleLiveMessage('nope', undefined)).toEqual({ kind: 'invalid' })
  })

  it.each([[4], [3], [1]])('T-2.44 returns duplicate for seq %i when the applied seq is 4', (seq) => {
    expect(handleLiveMessage(JSON.stringify(update(seq)), 4)).toEqual({ kind: 'duplicate' })
  })

  it('T-2.45 returns apply with the parsed event when seq is one above the applied seq', () => {
    const event = update(5)

    expect(handleLiveMessage(JSON.stringify(event), 4)).toEqual({ kind: 'apply', event })
  })

  it('T-2.45 applies seq 1 when the applied seq is 0', () => {
    const event = created(1, REQUEST_A, 'Fix login')

    expect(handleLiveMessage(JSON.stringify(event), 0)).toEqual({ kind: 'apply', event })
  })

  it.each([[6], [7], [100]])('T-2.46 returns gap for seq %i when the applied seq is 4', (seq) => {
    expect(handleLiveMessage(JSON.stringify(update(seq)), 4)).toEqual({ kind: 'gap' })
  })
})
