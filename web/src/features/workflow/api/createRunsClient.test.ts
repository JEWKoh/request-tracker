import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRunsClient } from './createRunsClient'
import { DemoRunsClient } from './DemoRunsClient'
import { HttpRunsClient } from './HttpRunsClient'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('createRunsClient', () => {
  it('T-3.105 returns HttpRunsClient when NEXT_PUBLIC_WORKFLOW_URL is set', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', undefined)
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', 'http://workflow.test')

    expect(createRunsClient()).toBeInstanceOf(HttpRunsClient)
  })

  it('T-3.105 throws a setup error naming NEXT_PUBLIC_WORKFLOW_URL when it is not set', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', undefined)
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', undefined)

    expect(() => createRunsClient()).toThrow('NEXT_PUBLIC_WORKFLOW_URL is not set')
  })

  it('T-3.105 throws the same setup error when the URL is empty and demo mode is "false"', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', '')

    expect(() => createRunsClient()).toThrow('NEXT_PUBLIC_WORKFLOW_URL is not set')
  })

  it('T-3.105 returns DemoRunsClient in demo mode, with no URL and no network call', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', undefined)
    const source = { onCreated: vi.fn(() => () => {}), assignOnCall: vi.fn() }

    const client = createRunsClient({ source, onAssigned: () => {}, onChange: () => {} })

    expect(client).toBeInstanceOf(DemoRunsClient)
    expect(await client.listRuns()).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('T-3.105 throws in demo mode when it is not given the demo client to read creations from', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')

    expect(() => createRunsClient()).toThrow('Demo mode needs the demo client')
  })

  it('T-3.105 ignores the demo client outside demo mode and uses the workflow URL', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', 'http://workflow.test')
    const source = { onCreated: vi.fn(() => () => {}), assignOnCall: vi.fn() }

    expect(createRunsClient({ source, onAssigned: () => {}, onChange: () => {} })).toBeInstanceOf(HttpRunsClient)
  })
})
