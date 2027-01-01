import { afterEach, describe, expect, it } from 'vitest'
import type { Broadcaster } from '../src/services/Broadcaster.js'
import { createdEvent } from './events.js'
import { startServer, type TestServer } from './support.js'

let ctx: TestServer

afterEach(async () => {
  await ctx.close()
})

describe('unmatched routes', () => {
  it.each([
    ['GET', '/publish'],
    ['DELETE', '/publish'],
    ['POST', '/health'],
    ['GET', '/an/unknown/path'],
  ])('T-2.20 returns 404 not_found for %s %s, without the path in the message', async (method, path) => {
    ctx = await startServer()

    const res = await fetch(`${ctx.url}${path}`, { method })

    expect(res.status).toBe(404)
    expect(res.headers.get('content-type')).toMatch(/^application\/json/)
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'Not found.' } })
  })
})

describe('unexpected errors', () => {
  it('T-2.21 returns 500 internal_error with a generic body and logs the real error', async () => {
    const failing: Broadcaster = {
      add: () => {},
      remove: () => {},
      clients: () => [],
      broadcast: () => {
        throw new Error('disk /var/secret/path exploded')
      },
    }
    ctx = await startServer({ broadcaster: failing })

    const res = await ctx.publish(createdEvent(1))
    const text = await res.text()

    expect(res.status).toBe(500)
    expect(JSON.parse(text)).toEqual({ error: { code: 'internal_error', message: 'Something went wrong.' } })
    expect(text).not.toContain('secret')
    expect(ctx.logger.lines.join('\n')).toContain('disk /var/secret/path exploded')
  })

  it('T-2.21 keeps serving after an unexpected error', async () => {
    let fail = true
    const flaky: Broadcaster = {
      add: () => {},
      remove: () => {},
      clients: () => [],
      broadcast: () => {
        if (fail) throw new Error('once')
      },
    }
    ctx = await startServer({ broadcaster: flaky })
    expect((await ctx.publish(createdEvent(1))).status).toBe(500)

    fail = false

    expect((await ctx.publish(createdEvent(2))).status).toBe(202)
  })
})
