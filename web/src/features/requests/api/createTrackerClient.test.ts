import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTrackerClient } from './createTrackerClient'
import { DemoClient } from './DemoClient'
import { HttpClient } from './HttpClient'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('createTrackerClient', () => {
  it('T-1.94 returns DemoClient when NEXT_PUBLIC_DEMO is true, then HttpClient once it is unset', () => {
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    expect(createTrackerClient()).toBeInstanceOf(DemoClient)

    vi.stubEnv('NEXT_PUBLIC_DEMO', undefined)
    expect(createTrackerClient()).toBeInstanceOf(HttpClient)
  })

  it('T-1.94 returns HttpClient when NEXT_PUBLIC_DEMO is any other value', () => {
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')

    expect(createTrackerClient()).toBeInstanceOf(HttpClient)
  })

  it('T-1.94 needs no history URL in demo mode, and throws without one otherwise', () => {
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', undefined)
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    expect(createTrackerClient()).toBeInstanceOf(DemoClient)

    vi.stubEnv('NEXT_PUBLIC_DEMO', undefined)
    expect(() => createTrackerClient()).toThrow('NEXT_PUBLIC_HISTORY_URL is not set')
  })
})
