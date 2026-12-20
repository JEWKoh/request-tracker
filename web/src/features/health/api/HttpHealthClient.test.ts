import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpHealthClient } from './HttpHealthClient'

const BASE_URL = 'http://history.test'

function response(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => vi.useRealTimers())

describe('HttpHealthClient', () => {
  it('T-4.18 is up for 200 with { "status": "ok" }, and asks <base>/health with only an abort signal, so no header and no token', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => response(200, '{"status":"ok"}'))
    const client = new HttpHealthClient(`${BASE_URL}/`, fetchFn)

    expect(await client.isUp()).toBe(true)

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn).toHaveBeenCalledWith(`${BASE_URL}/health`, { signal: expect.any(AbortSignal) })
  })

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 500 answer', async () => response(500, '{"status":"ok"}')],
    ['a 201 answer', async () => response(201, '{"status":"ok"}')],
    ['a body that is not JSON', async () => response(200, 'ok')],
    ['a status that is not "ok"', async () => response(200, '{"status":"down"}')],
    ['an extra field', async () => response(200, '{"status":"ok","extra":1}')],
    ['a body that is not an object', async () => response(200, '"ok"')],
  ])('T-4.19 is down, and throws nothing, for %s', async (_name, answer) => {
    const client = new HttpHealthClient(BASE_URL, vi.fn<typeof fetch>(answer))

    await expect(client.isUp()).resolves.toBe(false)
  })

  it('T-4.59 is down when the service has not answered after 2 seconds, and still waiting at 1.999 seconds', async () => {
    vi.useFakeTimers()
    // A service that never answers: the promise ends only when the request is aborted.
    const fetchFn = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        }),
    )
    const settled = vi.fn()
    const result = new HttpHealthClient(BASE_URL, fetchFn).isUp().then(settled)

    await vi.advanceTimersByTimeAsync(1999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await result

    expect(settled).toHaveBeenCalledWith(false)
  })

  it('T-4.60 leaves no timer running after the service has answered', async () => {
    vi.useFakeTimers()
    const client = new HttpHealthClient(BASE_URL, vi.fn<typeof fetch>(async () => response(200, '{"status":"ok"}')))

    expect(await client.isUp()).toBe(true)

    expect(vi.getTimerCount()).toBe(0)
  })
})
