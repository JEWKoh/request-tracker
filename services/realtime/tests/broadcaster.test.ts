import { describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { SetBroadcaster, type BroadcastClient } from '../src/services/Broadcaster.js'

function fakeClient(send: BroadcastClient['send'], readyState: number = WebSocket.OPEN) {
  return { readyState, send: vi.fn(send), terminate: vi.fn(), ping: vi.fn() }
}

describe('SetBroadcaster', () => {
  it('T-2.6 keeps sending to the others when one client send throws, and removes that client', () => {
    const broadcaster = new SetBroadcaster()
    const failing = fakeClient(() => {
      throw new Error('socket is gone')
    })
    const healthy = fakeClient(() => {})
    broadcaster.add(failing)
    broadcaster.add(healthy)

    broadcaster.broadcast('first')
    broadcaster.broadcast('second')

    expect(healthy.send).toHaveBeenCalledTimes(2)
    expect(failing.send).toHaveBeenCalledTimes(1)
    expect(failing.terminate).toHaveBeenCalledTimes(1)
  })

  it('T-2.6 removes a client whose send reports an error through its callback', () => {
    const broadcaster = new SetBroadcaster()
    const failing = fakeClient((_data, callback) => callback?.(new Error('write failed')))
    const healthy = fakeClient(() => {})
    broadcaster.add(failing)
    broadcaster.add(healthy)

    broadcaster.broadcast('first')
    broadcaster.broadcast('second')

    expect(healthy.send).toHaveBeenCalledTimes(2)
    expect(failing.send).toHaveBeenCalledTimes(1)
    expect(failing.terminate).toHaveBeenCalledTimes(1)
  })

  it('T-2.6 does not send to a client that is not open', () => {
    const broadcaster = new SetBroadcaster()
    const closing = fakeClient(() => {}, WebSocket.CLOSING)
    broadcaster.add(closing)

    broadcaster.broadcast('first')

    expect(closing.send).not.toHaveBeenCalled()
  })

  it('T-2.6 does not send to a client after it is removed', () => {
    const broadcaster = new SetBroadcaster()
    const client = fakeClient(() => {})
    broadcaster.add(client)
    broadcaster.remove(client)

    broadcaster.broadcast('first')

    expect(client.send).not.toHaveBeenCalled()
  })
})
