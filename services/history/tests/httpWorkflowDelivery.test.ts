import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Event } from '../src/domain/types.js'
import { HttpWorkflowDelivery } from '../src/services/HttpWorkflowDelivery.js'
import type { DeliveryResult } from '../src/services/WorkflowDelivery.js'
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
  it('T-3.80 returns ok for a 202, after one POST to <WORKFLOW_URL>/events with the token, JSON and redirect error', async () => {
    const { fakeFetch, calls } = fetchReturning(202)

    const delivered = await new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)

    expect(delivered).toEqual({ ok: true })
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

  it.each([[200], [204], [400], [401], [500]])('T-3.81 returns not ok with the status for a %i', async (status) => {
    const { fakeFetch } = fetchReturning(status)

    await expect(new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)).resolves.toEqual({
      ok: false,
      reason: `status ${status}`,
      rejected: status >= 400 && status <= 499,
    })
  })

  it.each([
    ['a rejection', new TypeError('fetch failed'), 'TypeError'],
    ['a redirect error', new TypeError('fetch failed', { cause: new Error('unexpected redirect') }), 'TypeError'],
    ['an error whose message holds the token', new RangeError(`bad header Bearer ${TOKEN}`), 'RangeError'],
    ['a rejection that is not an Error', 'not an error', 'unknown error'],
  ])('T-3.81 returns not ok with only the error name, and does not throw, for %s', async (_name, error, reason) => {
    const rejecting: typeof fetch = () => Promise.reject(error)

    await expect(new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, rejecting).deliver(EVENT)).resolves.toEqual({ ok: false, reason, rejected: false })
  })

  it('T-3.81 aborts a fetch with no answer after 2 seconds and returns not ok with AbortError', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const hanging: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        signal = init?.signal ?? undefined
        signal?.addEventListener('abort', () => reject(signal?.reason))
      })
    let result: DeliveryResult | undefined
    void new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, hanging).deliver(EVENT).then((value) => (result = value))

    await vi.advanceTimersByTimeAsync(1999)
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    expect(signal?.aborted).toBe(true)
    expect(result).toEqual({ ok: false, reason: 'AbortError', rejected: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('T-3.81 leaves no pending timer once a delivery has finished', async () => {
    vi.useFakeTimers()
    const { fakeFetch } = fetchReturning(202)

    await new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)

    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    [202, undefined],
    [400, true],
    [422, true],
    [429, true],
    [500, false],
    [503, false],
    [302, false],
    [200, false],
  ])('T-6.1 answers %i with rejected %s and no body in the reason', async (status, rejected) => {
    const { fakeFetch } = fetchReturning(status)

    const result = await new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)

    if (rejected === undefined) expect(result).toEqual({ ok: true })
    else expect(result).toEqual({ ok: false, reason: `status ${status}`, rejected })
    expect(JSON.stringify(result)).not.toContain('body')
  })

  it('T-6.1 is not rejected for a network error', async () => {
    const rejecting: typeof fetch = () => Promise.reject(new TypeError('fetch failed'))

    await expect(new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, rejecting).deliver(EVENT)).resolves.toEqual({
      ok: false,
      reason: 'TypeError',
      rejected: false,
    })
  })

  it.each([[202], [400], [503]])('T-6.18 cancels the body of a %i answer once', async (status) => {
    const cancel = vi.fn(() => Promise.resolve())
    const fakeFetch = (() => Promise.resolve({ status, body: { cancel } })) as unknown as typeof fetch

    await new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)

    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('T-6.19 ignores a cancel that rejects, and the result does not change', async () => {
    const cancel = vi.fn(() => Promise.reject(new Error('boom')))
    const fakeFetch = (() => Promise.resolve({ status: 400, body: { cancel } })) as unknown as typeof fetch

    const result = await new HttpWorkflowDelivery(WORKFLOW_URL, TOKEN, fakeFetch).deliver(EVENT)
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(result).toEqual({ ok: false, reason: 'status 400', rejected: true })
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})
