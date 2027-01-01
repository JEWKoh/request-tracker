import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Event } from '../src/domain/types.js'
import { HttpEventPublisher } from '../src/services/HttpEventPublisher.js'
import { created } from './events.js'
import { recordingLogger } from './support.js'

const TOKEN = randomBytes(16).toString('hex')
const REALTIME_URL = 'http://127.0.0.1:3002'
const EVENT: Event = created(7, '00000000-0000-4000-8000-00000000000a', 'Fix printer')

type FetchCall = { url: string; init: RequestInit }

function fetchReturning(status: number) {
  const calls: FetchCall[] = []
  const fakeFetch: typeof fetch = (url, init) => {
    calls.push({ url: String(url), init: init ?? {} })
    return Promise.resolve(new Response(null, { status }))
  }
  return { fakeFetch, calls }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('HttpEventPublisher', () => {
  it('T-2.35 sends one POST to <REALTIME_URL>/publish with the token, a JSON content type and the event', async () => {
    const { fakeFetch, calls } = fetchReturning(202)
    const logger = recordingLogger()

    new HttpEventPublisher(REALTIME_URL, TOKEN, fakeFetch, logger).publish(EVENT)

    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call?.url).toBe(`${REALTIME_URL}/publish`)
    expect(call?.init.method).toBe('POST')
    expect(call?.init.headers).toEqual({ authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' })
    expect(JSON.parse(String(call?.init.body))).toEqual(EVENT)
    await vi.waitFor(() => expect(logger.warnings).toEqual([]))
  })

  it('T-2.35 publishes to /publish even when REALTIME_URL has a trailing slash', () => {
    const { fakeFetch, calls } = fetchReturning(202)

    new HttpEventPublisher('http://127.0.0.1:3002/', TOKEN, fakeFetch, recordingLogger()).publish(EVENT)

    expect(calls[0]?.url).toBe('http://127.0.0.1:3002/publish')
  })

  it('T-2.36 does not throw and logs one warning without the token when fetch rejects', async () => {
    const logger = recordingLogger()
    const rejecting: typeof fetch = () => Promise.reject(new TypeError(`fetch failed, Bearer ${TOKEN}`))
    const publisher = new HttpEventPublisher(REALTIME_URL, TOKEN, rejecting, logger)

    expect(() => publisher.publish(EVENT)).not.toThrow()

    await vi.waitFor(() => expect(logger.warnings).toHaveLength(1))
    expect(logger.warnings[0]).toBe('Publishing event seq 7 to realtime failed: TypeError.')
    expect(JSON.stringify(logger.warnings)).not.toContain(TOKEN)
  })

  it.each([[401], [500]])('T-2.37 logs one warning with the status and no token when fetch returns %i', async (status) => {
    const { fakeFetch } = fetchReturning(status)
    const logger = recordingLogger()

    new HttpEventPublisher(REALTIME_URL, TOKEN, fakeFetch, logger).publish(EVENT)

    await vi.waitFor(() => expect(logger.warnings).toHaveLength(1))
    expect(logger.warnings[0]).toBe(`Publishing event seq 7 to realtime failed with status ${status}.`)
    expect(JSON.stringify(logger.warnings)).not.toContain(TOKEN)
  })

  it('T-2.38 returns at once, aborts a fetch that never settles after the timeout and logs a warning', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const hanging: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        signal = init?.signal ?? undefined
        signal?.addEventListener('abort', () => reject(signal?.reason))
      })
    const logger = recordingLogger()

    expect(new HttpEventPublisher(REALTIME_URL, TOKEN, hanging, logger, 2000).publish(EVENT)).toBeUndefined()

    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1999)
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(signal?.aborted).toBe(true)
    expect(logger.warnings).toEqual(['Publishing event seq 7 to realtime failed: AbortError.'])
  })

  it('T-2.38 uses a 2 second timeout by default', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const hanging: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        signal = init?.signal ?? undefined
        signal?.addEventListener('abort', () => reject(signal?.reason))
      })

    new HttpEventPublisher(REALTIME_URL, TOKEN, hanging, recordingLogger()).publish(EVENT)
    await vi.advanceTimersByTimeAsync(2000)

    expect(signal?.aborted).toBe(true)
  })

  it('T-2.38 leaves no pending timer once the publish has finished', async () => {
    vi.useFakeTimers()
    const { fakeFetch } = fetchReturning(202)

    new HttpEventPublisher(REALTIME_URL, TOKEN, fakeFetch, recordingLogger()).publish(EVENT)
    await vi.advanceTimersByTimeAsync(0)

    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([[202], [500]])('T-6.17 cancels the body of a %i answer once, and the result is the same', async (status) => {
    const cancel = vi.fn(() => Promise.resolve())
    const fakeFetch = (() => Promise.resolve({ status, body: { cancel } })) as unknown as typeof fetch
    const logger = recordingLogger()

    new HttpEventPublisher(REALTIME_URL, TOKEN, fakeFetch, logger).publish(EVENT)

    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1))
    expect(logger.warnings).toEqual(status === 202 ? [] : [`Publishing event seq 7 to realtime failed with status ${status}.`])
  })

  it('T-6.17 does not fail when the response has no body', async () => {
    const { fakeFetch } = fetchReturning(500)
    const logger = recordingLogger()

    new HttpEventPublisher(REALTIME_URL, TOKEN, fakeFetch, logger).publish(EVENT)

    await vi.waitFor(() => expect(logger.warnings).toEqual(['Publishing event seq 7 to realtime failed with status 500.']))
  })

  it('T-6.19 ignores a cancel that rejects, with no unhandled rejection', async () => {
    const cancel = vi.fn(() => Promise.reject(new Error('boom')))
    const fakeFetch = (() => Promise.resolve({ status: 500, body: { cancel } })) as unknown as typeof fetch
    const logger = recordingLogger()

    new HttpEventPublisher(REALTIME_URL, TOKEN, fakeFetch, logger).publish(EVENT)

    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(logger.warnings).toEqual(['Publishing event seq 7 to realtime failed with status 500.'])
  })
})
