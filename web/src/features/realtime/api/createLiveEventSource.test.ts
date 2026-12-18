import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeChannelPair } from '../../requests/testing'
import { BroadcastChannelSource } from './BroadcastChannelSource'
import { createLiveEventSource } from './createLiveEventSource'
import { WebSocketSource } from './WebSocketSource'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('createLiveEventSource', () => {
  it('T-2.54 throws a setup error in normal mode without NEXT_PUBLIC_REALTIME_URL', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', undefined)
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', undefined)

    expect(() => createLiveEventSource()).toThrow('NEXT_PUBLIC_REALTIME_URL is not set')
  })

  it('T-2.54 throws when NEXT_PUBLIC_REALTIME_URL is empty', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', '')

    expect(() => createLiveEventSource()).toThrow('NEXT_PUBLIC_REALTIME_URL is not set')
  })

  it('returns a WebSocketSource in normal mode, and opens nothing until subscribe', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', undefined)
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', 'ws://realtime.test')
    const socket = vi.fn()
    vi.stubGlobal('WebSocket', socket)

    expect(createLiveEventSource()).toBeInstanceOf(WebSocketSource)
    expect(socket).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('needs no realtime URL in demo mode, and never opens a WebSocket', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', undefined)
    const socket = vi.fn()
    vi.stubGlobal('WebSocket', socket)

    const unsubscribe = createLiveEventSource().subscribe({ onMessage: vi.fn(), onOpen: vi.fn() })
    unsubscribe()

    expect(socket).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('T-2.70 returns a BroadcastChannelSource in demo mode when there is a channel, and opens no WebSocket', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', 'ws://realtime.test')
    const socket = vi.fn()
    vi.stubGlobal('WebSocket', socket)
    const [channel] = fakeChannelPair()

    const source = createLiveEventSource(channel)
    source.subscribe({ onMessage: vi.fn(), onOpen: vi.fn() })()

    expect(source).toBeInstanceOf(BroadcastChannelSource)
    expect(socket).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('T-2.70 returns a source that does nothing in demo mode without a channel', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    const socket = vi.fn()
    vi.stubGlobal('WebSocket', socket)
    const handlers = { onMessage: vi.fn(), onOpen: vi.fn() }

    const source = createLiveEventSource(undefined)
    source.subscribe(handlers)()

    expect(source).not.toBeInstanceOf(BroadcastChannelSource)
    expect(handlers.onMessage).not.toHaveBeenCalled()
    expect(handlers.onOpen).not.toHaveBeenCalled()
    expect(socket).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('T-2.70 ignores a channel outside demo mode and returns a WebSocketSource', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', 'ws://realtime.test')
    const [channel] = fakeChannelPair()

    expect(createLiveEventSource(channel)).toBeInstanceOf(WebSocketSource)
  })
})
