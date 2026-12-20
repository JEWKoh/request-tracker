import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHealthClients } from './createHealthClients'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('createHealthClients', () => {
  it('T-4.20 returns null in demo mode, where no service runs', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')

    expect(createHealthClients()).toBeNull()
  })

  it('T-4.20 returns a client for history and one for workflow, each using its own URL from the environment', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', 'http://workflow.test')
    const fetchSpy = vi.fn(async () => new Response('{"status":"ok"}', { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)

    const clients = createHealthClients()

    expect(clients).not.toBeNull()
    expect(await clients?.history.isUp()).toBe(true)
    expect(fetchSpy).toHaveBeenLastCalledWith('http://history.test/health', { signal: expect.any(AbortSignal) })
    expect(await clients?.workflow.isUp()).toBe(true)
    expect(fetchSpy).toHaveBeenLastCalledWith('http://workflow.test/health', { signal: expect.any(AbortSignal) })
  })

  it.each(['NEXT_PUBLIC_HISTORY_URL', 'NEXT_PUBLIC_WORKFLOW_URL'])('T-4.20 throws an error that names %s when it is not set', (name) => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'false')
    vi.stubEnv('NEXT_PUBLIC_HISTORY_URL', 'http://history.test')
    vi.stubEnv('NEXT_PUBLIC_WORKFLOW_URL', 'http://workflow.test')
    vi.stubEnv(name, '')

    expect(() => createHealthClients()).toThrow(name)
  })
})
