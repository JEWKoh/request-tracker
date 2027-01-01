import { describe, expect, it, vi } from 'vitest'
import { createEngine } from './engine/engine'
import { HttpClient, REQUEST_TIMEOUT_MS } from './HttpClient'
import { TrackerError } from './TrackerClient'
import { fakeHistoryFetch } from '../testing/fakeHistoryFetch'
import { runTrackerClientContract } from '../testing/trackerClientContract'

const BASE_URL = 'http://history.test'
const GENERIC_MESSAGE = 'Something went wrong. Please try again.'

runTrackerClientContract('HttpClient', () => new HttpClient(BASE_URL, fakeHistoryFetch(createEngine())))

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('HttpClient', () => {
  it('T-1.55 throws invalid_response with the generic message when a 2xx body fails the schema', async () => {
    const client = new HttpClient(BASE_URL, async () => jsonResponse(200, { requests: 'not a list', lastSeq: 0 }))

    const error = await client.listRequests().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'invalid_response', message: GENERIC_MESSAGE })
  })

  it('T-1.56 throws network with the generic message when fetch rejects', async () => {
    const client = new HttpClient(BASE_URL, async () => {
      throw new TypeError('Failed to fetch')
    })

    const error = await client.listRequests().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'network', message: GENERIC_MESSAGE })
  })

  it('T-1.57 throws api with status, code and message for a 404 with a valid ApiError', async () => {
    const client = new HttpClient(BASE_URL, async () =>
      jsonResponse(404, { error: { code: 'not_found', message: 'Request not found.' } }),
    )

    const error = await client.listRequests().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'api', status: 404, code: 'not_found', message: 'Request not found.' })
  })

  // A fetch that never answers and rejects when its signal aborts, as the real one does.
  const hangingFetch: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    })

  it.each([
    ['listRequests', (c: HttpClient) => c.listRequests()],
    ['createRequest', (c: HttpClient) => c.createRequest({ actor: 'Alice', title: 'T', priority: 'normal', assignee: null })],
    ['updateRequest', (c: HttpClient) => c.updateRequest('r', { actor: 'Alice', changes: { title: 'T' } })],
    ['listEvents', (c: HttpClient) => c.listEvents('r')],
    ['undo', (c: HttpClient) => c.undo('r', { actor: 'Alice' })],
    ['createDraft', (c: HttpClient) => c.createDraft('r', { actor: 'Alice', branchEventId: crypto.randomUUID() })],
    ['mergeDraft', (c: HttpClient) => c.mergeDraft('d', { actor: 'Alice', resolutions: [] })],
  ])('T-6.52 %s throws network with the generic message when history does not answer in time', async (_name, call) => {
    const client = new HttpClient(BASE_URL, hangingFetch, 20)

    const error = await call(client).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'network', message: GENERIC_MESSAGE })
  })

  it('T-6.52 does not affect an answer that arrives in time', async () => {
    const client = new HttpClient(BASE_URL, async () => jsonResponse(200, { requests: [], lastSeq: 0 }), 20)

    await expect(client.listRequests()).resolves.toEqual({ requests: [], lastSeq: 0 })
  })

  it('T-6.53 asks AbortSignal.timeout for 10000 ms by default and passes the signal on every call', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(200, { requests: [], lastSeq: 0 }))
    const client = new HttpClient(BASE_URL, fetchFn)

    await client.listRequests()

    expect(REQUEST_TIMEOUT_MS).toBe(10_000)
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(fetchFn.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
    timeout.mockRestore()
  })
})
