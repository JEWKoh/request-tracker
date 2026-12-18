import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDemoChannel, DEMO_CHANNEL_NAME } from './createDemoChannel'

class RecordingChannel {
  static created: RecordingChannel[] = []
  constructor(readonly name: string) {
    RecordingChannel.created.push(this)
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  RecordingChannel.created = []
})

describe('createDemoChannel', () => {
  it('T-2.70 opens one channel with the demo name in demo mode', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubGlobal('BroadcastChannel', RecordingChannel)

    const channel = createDemoChannel()

    expect(channel).toBeInstanceOf(RecordingChannel)
    expect(RecordingChannel.created.map((created) => created.name)).toEqual(['request-tracker:demo:events'])
    expect(DEMO_CHANNEL_NAME).toBe('request-tracker:demo:events')
  })

  it('T-2.70 returns undefined when BroadcastChannel is not defined', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubGlobal('BroadcastChannel', undefined)

    expect(createDemoChannel()).toBeUndefined()
  })

  it('T-2.70 returns undefined and opens nothing when not in demo mode', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubGlobal('BroadcastChannel', RecordingChannel)

    expect(createDemoChannel()).toBeUndefined()
    expect(RecordingChannel.created).toEqual([])
  })

  it('T-2.70 returns undefined and opens nothing during the server render, where there is no window', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubGlobal('BroadcastChannel', RecordingChannel)
    vi.stubGlobal('window', undefined)

    expect(createDemoChannel()).toBeUndefined()
    expect(RecordingChannel.created).toEqual([])
  })

  it('T-2.70 returns undefined when opening the channel throws', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubGlobal('BroadcastChannel', function Throwing() {
      throw new DOMException('Not allowed', 'SecurityError')
    })

    expect(createDemoChannel()).toBeUndefined()
  })
})
