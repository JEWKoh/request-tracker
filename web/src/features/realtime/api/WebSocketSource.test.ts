import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocketSource, type SocketLike } from './WebSocketSource'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

// A socket that a test drives by hand. `send` exists only to prove it is never called.
function fakeSocket() {
  const socket = {
    onopen: null as SocketLike['onopen'],
    onmessage: null as SocketLike['onmessage'],
    onclose: null as SocketLike['onclose'],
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
  // random 0.5 makes each delay three quarters of its cap: 750, 1500, 3000 ms and so on.
  const source = new WebSocketSource('ws://realtime.test/ws', {
    createSocket,
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    random: () => 0.5,
  })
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

  describe('reconnecting', () => {
    const close = (socket: ReturnType<typeof fakeSocket> | undefined) => socket?.onclose?.(new CloseEvent('close'))

    it('T-2.56 creates a new socket after the backoff delay when the socket closes', () => {
      const { source, sockets, createSocket, handlers } = setup()
      source.subscribe(handlers)
      sockets[0]?.onopen?.(new Event('open'))

      close(sockets[0])
      vi.advanceTimersByTime(749)
      expect(createSocket).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(1)

      expect(createSocket).toHaveBeenCalledTimes(2)
      expect(createSocket).toHaveBeenLastCalledWith('ws://realtime.test/ws')
    })

    it('T-2.56 retries with growing delays when the first connection fails and each retry fails', () => {
      const { source, sockets, createSocket, handlers } = setup()
      source.subscribe(handlers)

      close(sockets[0])
      vi.advanceTimersByTime(750)
      expect(createSocket).toHaveBeenCalledTimes(2)
      close(sockets[1])
      vi.advanceTimersByTime(1499)
      expect(createSocket).toHaveBeenCalledTimes(2)
      vi.advanceTimersByTime(1)
      expect(createSocket).toHaveBeenCalledTimes(3)
      close(sockets[2])
      vi.advanceTimersByTime(3000)

      expect(createSocket).toHaveBeenCalledTimes(4)
      expect(handlers.onOpen).not.toHaveBeenCalled()
    })

    it('T-2.56 tries again later when creating the socket throws', () => {
      const { source, handlers, createSocket } = setup()
      createSocket.mockImplementationOnce(() => {
        throw new SyntaxError('bad url')
      })

      expect(() => source.subscribe(handlers)).not.toThrow()
      vi.advanceTimersByTime(750)

      expect(createSocket).toHaveBeenCalledTimes(2)
    })

    it('T-2.57 calls onOpen when a reconnect succeeds, and the next delay starts from attempt 0', () => {
      const { source, sockets, createSocket, handlers } = setup()
      source.subscribe(handlers)
      close(sockets[0])
      vi.advanceTimersByTime(750)
      close(sockets[1])
      vi.advanceTimersByTime(1500)
      expect(createSocket).toHaveBeenCalledTimes(3)

      sockets[2]?.onopen?.(new Event('open'))
      expect(handlers.onOpen).toHaveBeenCalledTimes(1)
      close(sockets[2])
      vi.advanceTimersByTime(749)
      expect(createSocket).toHaveBeenCalledTimes(3)
      vi.advanceTimersByTime(1)

      expect(createSocket).toHaveBeenCalledTimes(4)
    })

    it('T-2.58 cancels a pending reconnect on unsubscribe', () => {
      const { source, sockets, createSocket, handlers } = setup()
      const unsubscribe = source.subscribe(handlers)
      close(sockets[0])
      expect(vi.getTimerCount()).toBe(1)

      unsubscribe()
      vi.advanceTimersByTime(60_000)

      expect(vi.getTimerCount()).toBe(0)
      expect(createSocket).toHaveBeenCalledTimes(1)
    })

    it('T-2.58 does not reconnect when the socket closes because of unsubscribe', () => {
      const { source, sockets, createSocket, handlers } = setup()
      const unsubscribe = source.subscribe(handlers)

      unsubscribe()
      close(sockets[0])
      vi.advanceTimersByTime(60_000)

      expect(createSocket).toHaveBeenCalledTimes(1)
    })

    it('T-2.58 never sends on any socket across reconnects', () => {
      const { source, sockets, handlers } = setup()
      source.subscribe(handlers)
      close(sockets[0])
      vi.advanceTimersByTime(750)
      sockets[1]?.onopen?.(new Event('open'))
      sockets[1]?.onmessage?.(new MessageEvent('message', { data: 'x' }))

      expect(sockets.map((socket) => socket.send.mock.calls.length)).toEqual([0, 0])
    })
  })
})
