import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRunsClient } from './createRunsClient'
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

  it('T-3.105 needs no URL in demo mode, and makes no network call', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', undefined)

    const client = createRunsClient()

    expect(await client.listRuns()).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
