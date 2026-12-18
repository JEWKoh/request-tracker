import { afterEach, describe, expect, it } from 'vitest'
import { createdEvent } from './events.js'
import { startServer, type TestServer } from './support.js'

let ctx: TestServer

afterEach(async () => {
  await ctx.close()
})

describe('GET /health', () => {
  it('T-2.2 returns 200 with only { status: "ok" }', async () => {
    ctx = await startServer()
    const res = await fetch(`${ctx.url}/health`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok' })
  })
})

describe('POST /publish', () => {
  it('T-2.3 returns 202 and sends the event as JSON to a connected client', async () => {
    ctx = await startServer()
    const client = await ctx.connect()
    const event = createdEvent(1)

    const res = await ctx.publish(event)

    expect(res.status).toBe(202)
    expect(JSON.parse(await client.next())).toEqual(event)
  })
})
