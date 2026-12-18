import { afterEach, describe, expect, it, vi } from 'vitest'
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
})
