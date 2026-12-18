import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Event } from '../src/domain/types.js'
import { HttpWorkflowDelivery } from '../src/services/HttpWorkflowDelivery.js'
import { created } from './events.js'

const TOKEN = randomBytes(32).toString('hex')
const WORKFLOW_URL = 'http://127.0.0.1:8000'
const EVENT: Event = created(4, '00000000-0000-4000-8000-00000000000a', 'Fix printer')

type FetchCall = { url: string; init: RequestInit }

function fetchReturning(status: number) {
  const calls: FetchCall[] = []
  const fakeFetch: typeof fetch = (url, init) => {
    calls.push({ url: String(url), init: init ?? {} })
    return Promise.resolve(new Response(status === 204 ? null : 'body', { status }))
  }
  return { fakeFetch, calls }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('HttpWorkflowDelivery', () => {
  it('T-3.80 returns true for a 202, after one POST to <WORKFLOW_URL>/events with the token, JSON and redirect error', async () => {
    const { fakeFetch, calls } = fetchReturning(202)

    const delivered = await new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)

    expect(delivered).toBe(true)
    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call?.url).toBe(`${WORKFLOW_URL}/events`)
    expect(call?.init.method).toBe('POST')
    expect(call?.init.headers).toEqual({ authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' })
    expect(call?.init.redirect).toBe('error')
    expect(JSON.parse(String(call?.init.body))).toEqual(EVENT)
  })

  it('T-3.80 posts to /events even when WORKFLOW_URL has a trailing slash', async () => {
    const { fakeFetch, calls } = fetchReturning(202)

    await new HttpWorkflowDelivery(`${WORKFLOW_URL}/`, TOKEN, fakeFetch).deliver(EVENT)

    expect(calls[0]?.url).toBe(`${WORKFLOW_URL}/events`)
  })

  it.each([[200], [204], [400], [401], [500]])('T-3.81 returns false for a %i', async (status) => {
    const { fakeFetch } = fetchReturning(status)

    await expect(new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)).resolves.toBe(false)
  })

  it.each([
    ['a rejection', new TypeError('fetch failed')],
    ['a redirect error', new TypeError('fetch failed', { cause: new Error('unexpected redirect') })],
  ])('T-3.81 returns false and does not throw for %s', async (_name, error) => {
    const rejecting: typeof fetch = () => Promise.reject(error)

    await expect(new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, rejecting).deliver(EVENT)).resolves.toBe(false)
  })

  it('T-3.81 aborts a fetch with no answer after 2 seconds and returns false', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const hanging: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        signal = init?.signal ?? undefined
        signal?.addEventListener('abort', () => reject(signal?.reason))
      })
    let result: boolean | undefined
    void new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, hanging).deliver(EVENT).then((value) => (result = value))

    await vi.advanceTimersByTimeAsync(1999)
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    expect(signal?.aborted).toBe(true)
    expect(result).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('T-3.81 leaves no pending timer once a delivery has finished', async () => {
    vi.useFakeTimers()
    const { fakeFetch } = fetchReturning(202)

    await new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)

    expect(vi.getTimerCount()).toBe(0)
  })
})
