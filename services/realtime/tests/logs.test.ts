import { afterEach, describe, expect, it } from 'vitest'
import type { Broadcaster } from '../src/services/Broadcaster.js'
import { createdEvent } from './events.js'
import { randomToken, startServer, type TestServer } from './support.js'

let ctx: TestServer

afterEach(async () => {
  await ctx.close()
})

describe('secrets', () => {
  it('T-2.22 never puts a token in a log line or a response, across the 401, 400, 404 and 500 cases', async () => {
    const failing: Broadcaster = {
      add: () => {},
      remove: () => {},
      clients: () => [],
      broadcast: () => {
        throw new Error('broadcast failed')
      },
    }
    ctx = await startServer({ broadcaster: failing })
    const wrongToken = randomToken()
    const anotherLinksToken = randomToken()
    const json = { 'content-type': 'application/json' }
    const bearer = (token: string) => ({ ...json, authorization: `Bearer ${token}` })

    const responses = [
      await ctx.postRaw(JSON.stringify(createdEvent(1)), json),
      await ctx.postRaw(JSON.stringify(createdEvent(1)), bearer(wrongToken)),
      await ctx.postRaw(JSON.stringify(createdEvent(1)), bearer(anotherLinksToken)),
      await ctx.postRaw(JSON.stringify(createdEvent(1)), bearer(ctx.token.slice(0, 5))),
      await ctx.postRaw('{not json', bearer(ctx.token)),
      await ctx.postRaw('x'.repeat(11 * 1024), bearer(ctx.token)),
      await ctx.postRaw(JSON.stringify({ ...createdEvent(1), extra: 1 }), bearer(ctx.token)),
      await fetch(`${ctx.url}/publish`, { headers: bearer(ctx.token) }),
      await ctx.postRaw(JSON.stringify(createdEvent(1)), bearer(ctx.token)),
    ]
    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401, 400, 413, 400, 404, 500])

    const output = [
      ...ctx.logger.lines,
      ...(await Promise.all(responses.map((res) => res.text()))),
      ...responses.map((res) => JSON.stringify([...res.headers])),
    ].join('\n')
    for (const token of [ctx.token, wrongToken, anotherLinksToken]) expect(output).not.toContain(token)
    expect(ctx.logger.lines.length).toBeGreaterThan(0)
  })
})
