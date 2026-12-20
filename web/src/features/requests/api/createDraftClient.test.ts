import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDraftClient } from './createDraftClient'
import { createTrackerClient } from './createTrackerClient'
import { DemoClient } from './DemoClient'
import { HttpClient } from './HttpClient'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('createDraftClient', () => {
  it('T-5.48 returns null in demo mode, with no network call', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', undefined)

    expect(createDraftClient()).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('T-5.48 returns an HttpClient when demo mode is off and the history URL is set', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', undefined)
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')

    expect(createDraftClient()).toBeInstanceOf(HttpClient)
  })

  it('T-5.48 returns an HttpClient when NEXT_PUBLIC_DEMO is "false"', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')

    expect(createDraftClient()).toBeInstanceOf(HttpClient)
  })

  it('T-5.48 throws a setup error naming NEXT_PUBLIC_HISTORY_URL when it is not set', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', '')

    expect(() => createDraftClient()).toThrow('NEXT_PUBLIC_HISTORY_URL is not set')
  })

  it('T-5.48 calls fetch without the client as this, as browsers require', async () => {
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')

    await createDraftClient()?.mergeDraft('00000000-0000-4000-8000-d00000000001', { actor: 'Alice' }).catch(() => {})

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.contexts[0]).not.toBeInstanceOf(HttpClient)
  })

  it('T-5.48 leaves createTrackerClient as it was: DemoClient in demo mode, HttpClient otherwise', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    expect(createTrackerClient()).toBeInstanceOf(DemoClient)

    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')
    expect(createTrackerClient()).toBeInstanceOf(HttpClient)
  })
})
