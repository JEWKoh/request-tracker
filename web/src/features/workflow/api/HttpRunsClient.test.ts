import { afterEach, describe, expect, it, vi } from 'vitest'
import { run, runsClientContract, type RunsHarness } from '../testing'
import { REQUEST_A } from '../../requests/testing'
import { HttpRunsClient } from './HttpRunsClient'
import { RunsError } from './RunsClient'
import type { Run } from './schemas'

const BASE_URL = 'http://workflow.test'
const MESSAGE = 'Run status unavailable'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// A fake workflow that holds a list of runs and answers GET /runs with it.
function fakeWorkflow(): RunsHarness {
  const runs: Run[] = []
  const fetchFn: typeof fetch = async () => jsonResponse(200, runs)
  return {
    client: new HttpRunsClient(BASE_URL, fetchFn),
    async addRun(requestId) {
      const n = runs.length + 1
      runs.push({ ...run(n, requestId, 'pending'), id: crypto.randomUUID(), eventId: crypto.randomUUID() })
    },
  }
}

runsClientContract('T-3.106', 'HttpRunsClient', fakeWorkflow)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('HttpRunsClient', () => {
  it('T-3.98 calls GET /runs on the workflow URL, with no Authorization header, and returns the runs', async () => {
    const runs = [run(1, REQUEST_A, 'running')]
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(200, runs))
    const client = new HttpRunsClient(`${BASE_URL}/`, fetchFn)

    const result = await client.listRuns()

    expect(result).toEqual(runs)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(`${BASE_URL}/runs`)
    expect(init?.method ?? 'GET').toBe('GET')
    expect(init?.body).toBeUndefined()
    expect(new Headers(init?.headers).has('authorization')).toBe(false)
  })

  it('T-6.54 calls fetch with the URL only and no options', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(200, []))
    const client = new HttpRunsClient(BASE_URL, fetchFn)

    await client.listRuns()

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn.mock.calls[0]).toEqual([`${BASE_URL}/runs`])
  })

  it.each([
    ['a network error', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 500', async () => jsonResponse(500, { error: { code: 'internal_error', message: 'Something went wrong.' } })],
    ['a 404', async () => jsonResponse(404, { error: { code: 'not_found', message: 'Not found.' } })],
    ['a 503 whose body is a valid list of runs', async () => jsonResponse(503, [run(1, REQUEST_A, 'running')])],
    ['a body that is not JSON', async () => new Response('<html>', { status: 200 })],
    ['a body that is not a list', async () => jsonResponse(200, { runs: [] })],
    ['a run with an unknown field', async () => jsonResponse(200, [{ ...run(1, REQUEST_A, 'pending'), extra: 1 }])],
    ['a run with a bad status', async () => jsonResponse(200, [{ ...run(1, REQUEST_A, 'pending'), status: 'lost' }])],
  ])('T-3.99 throws RunsError with the generic message for %s', async (_name, fetchFn) => {
    const client = new HttpRunsClient(BASE_URL, fetchFn as typeof fetch)

    const error = await client.listRuns().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(RunsError)
    expect((error as RunsError).message).toBe(MESSAGE)
  })

  it('T-3.99 logs the validation issues only when NODE_ENV is development', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = new HttpRunsClient(BASE_URL, async () => jsonResponse(200, [{ status: 'lost' }]))

    await client.listRuns().catch(() => {})
    expect(logged).not.toHaveBeenCalled()

    vi.stubEnv('NODE_ENV', 'development')
    await client.listRuns().catch(() => {})
    expect(logged).toHaveBeenCalledTimes(1)
  })
})
