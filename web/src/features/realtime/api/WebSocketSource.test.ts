import { describe, expect, it, vi } from 'vitest'
import { type SocketLike } from './WebSocketSource'
import { WebSocketSource } from './WebSocketSource'

// A socket that a test drives by hand. `send` exists only to prove it is never called.
function fakeSocket() {
  const socket = {
    onopen: null as SocketLike['onopen'],
    onmessage: null as SocketLike['onmessage'],
    close: vi.fn(),
    send: vi.fn(),
  }
  return socket
}

function setup() {
  const sockets: ReturnType<typeof fakeSocket>[] = []
  const createSocket = vi.fn((_url: string) => {
    const socket = fakeSocket()
    sockets.push(socket)
    return socket
  })
  const source = new WebSocketSource('ws://realtime.test/ws', { createSocket })
  const handlers = { onMessage: vi.fn(), onOpen: vi.fn() }
  return { sockets, createSocket, source, handlers }
}

describe('WebSocketSource', () => {
  it('T-2.58 opens no socket until subscribe, then opens one at the given URL', () => {
    const { source, createSocket, handlers } = setup()
    expect(createSocket).not.toHaveBeenCalled()

    source.subscribe(handlers)

    expect(createSocket).toHaveBeenCalledTimes(1)
    expect(createSocket).toHaveBeenCalledWith('ws://realtime.test/ws')
  })

  it('T-2.58 passes each message data to onMessage unchanged, and calls onOpen when the socket opens', () => {
    const { source, sockets, handlers } = setup()
    source.subscribe(handlers)

    sockets[0]?.onopen?.(new Event('open'))
    sockets[0]?.onmessage?.(new MessageEvent('message', { data: '{"seq":1}' }))
    sockets[0]?.onmessage?.(new MessageEvent('message', { data: 42 }))

    expect(handlers.onOpen).toHaveBeenCalledTimes(1)
    expect(handlers.onMessage.mock.calls).toEqual([['{"seq":1}'], [42]])
  })

  it('T-2.58 never sends, and closes the socket on unsubscribe', () => {
    const { source, sockets, handlers } = setup()
    const unsubscribe = source.subscribe(handlers)
    sockets[0]?.onopen?.(new Event('open'))
    sockets[0]?.onmessage?.(new MessageEvent('message', { data: 'x' }))

    unsubscribe()

    expect(sockets[0]?.send).not.toHaveBeenCalled()
    expect(sockets[0]?.close).toHaveBeenCalledTimes(1)
  })

  it('T-2.58 ignores messages that arrive after unsubscribe', () => {
    const { source, sockets, handlers } = setup()
    source.subscribe(handlers)()

    sockets[0]?.onmessage?.(new MessageEvent('message', { data: 'late' }))
    sockets[0]?.onopen?.(new Event('open'))

    expect(handlers.onMessage).not.toHaveBeenCalled()
    expect(handlers.onOpen).not.toHaveBeenCalled()
  })
})
