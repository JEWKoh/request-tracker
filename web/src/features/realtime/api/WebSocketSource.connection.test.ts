import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocketSource, type SocketLike } from './WebSocketSource'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function fakeSocket() {
  return {
    onopen: null as SocketLike['onopen'],
    onmessage: null as SocketLike['onmessage'],
    onclose: null as SocketLike['onclose'],
    close: vi.fn(),
  }
}

// createSocket throws for the first `failures` calls, and returns a socket that the test drives after that.
function setup(failures = 0) {
  const sockets: ReturnType<typeof fakeSocket>[] = []
  let calls = 0
  const createSocket = vi.fn((_url: string) => {
    if (calls++ < failures) throw new Error('The socket could not be created')
    const socket = fakeSocket()
    sockets.push(socket)
    return socket
  })
  // random 0.5 makes the first reconnect wait 750 ms.
  const source = new WebSocketSource('ws://realtime.test/ws', {
    createSocket,
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    random: () => 0.5,
  })
  const handlers = { onMessage: vi.fn(), onOpen: vi.fn() }
  const listener = vi.fn()
  source.subscribeConnection(listener)
  return { sockets, createSocket, source, handlers, listener }
}

describe('WebSocketSource connection state', () => {
  it('T-4.25 is checking before the socket opens, and nobody is told when the subscription starts', () => {
    const { source, handlers, listener } = setup()
    expect(source.getConnection()).toBe('checking')

    source.subscribe(handlers)

    expect(source.getConnection()).toBe('checking')
    expect(listener).not.toHaveBeenCalled()
  })

  it('T-4.25 is up when the socket opens, and the listener is told once', () => {
    const { source, sockets, handlers, listener } = setup()
    source.subscribe(handlers)

    sockets[0]?.onopen?.(new Event('open'))

    expect(source.getConnection()).toBe('up')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('T-4.25 is down when the socket closes, and up again when the reconnect opens, with the reconnect timing unchanged', () => {
    const { source, sockets, createSocket, handlers, listener } = setup()
    source.subscribe(handlers)
    sockets[0]?.onopen?.(new Event('open'))

    sockets[0]?.onclose?.(new CloseEvent('close'))

    expect(source.getConnection()).toBe('down')
    expect(listener).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(749)
    expect(createSocket).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(createSocket).toHaveBeenCalledTimes(2)
    expect(source.getConnection()).toBe('down')

    sockets[1]?.onopen?.(new Event('open'))

    expect(source.getConnection()).toBe('up')
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('T-4.25 is down when createSocket throws, and up when a later attempt opens', () => {
    const { source, sockets, handlers, listener } = setup(1)

    source.subscribe(handlers)

    expect(source.getConnection()).toBe('down')
    expect(listener).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(750)
    sockets[0]?.onopen?.(new Event('open'))
    expect(source.getConnection()).toBe('up')
  })

  it('T-4.25 does not tell the listener again when the state does not change', () => {
    const { source, sockets, handlers, listener } = setup()
    source.subscribe(handlers)

    sockets[0]?.onclose?.(new CloseEvent('close'))
    vi.advanceTimersByTime(750)
    sockets[1]?.onclose?.(new CloseEvent('close'))

    expect(source.getConnection()).toBe('down')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('T-4.25 ignores an open or a close that arrives after the subscription ended', () => {
    const { source, sockets, handlers, listener } = setup()
    const unsubscribe = source.subscribe(handlers)
    unsubscribe()

    sockets[0]?.onopen?.(new Event('open'))
    sockets[0]?.onclose?.(new CloseEvent('close'))

    expect(source.getConnection()).toBe('checking')
    expect(listener).not.toHaveBeenCalled()
  })

  it('T-4.25 stops telling a listener that unsubscribed from the connection state', () => {
    const { source, sockets, handlers } = setup()
    const later = vi.fn()
    const stop = source.subscribeConnection(later)
    source.subscribe(handlers)
    stop()

    sockets[0]?.onopen?.(new Event('open'))

    expect(later).not.toHaveBeenCalled()
  })
})
