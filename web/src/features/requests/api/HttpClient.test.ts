import { describe, expect, it } from 'vitest'
import { createEngine } from './engine/engine'
import { HttpClient } from './HttpClient'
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
})
