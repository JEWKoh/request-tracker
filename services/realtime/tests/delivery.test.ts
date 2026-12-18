import { afterEach, describe, expect, it } from 'vitest'
import { SetBroadcaster, type BroadcastClient } from '../src/services/Broadcaster.js'
import { createdEvent } from './events.js'
import { startServer, type TestServer } from './support.js'

let ctx: TestServer

afterEach(async () => {
  await ctx.close()
})

describe('delivery to clients', () => {
  it('T-2.4 sends the event to all three connected clients', async () => {
    ctx = await startServer()
    const clients = [await ctx.connect(), await ctx.connect(), await ctx.connect()]
    const event = createdEvent(1)

    const res = await ctx.publish(event)

    expect(res.status).toBe(202)
    for (const client of clients) expect(JSON.parse(await client.next())).toEqual(event)
  })

  it('T-2.5 returns 202 and reaches the other two clients when one closed before the publish', async () => {
    ctx = await startServer()
    const closing = await ctx.connect()
    const others = [await ctx.connect(), await ctx.connect()]
    const closed = new Promise<void>((resolve) => closing.socket.once('close', () => resolve()))
    closing.socket.close()
    await closed
    const event = createdEvent(1)

    const res = await ctx.publish(event)

    expect(res.status).toBe(202)
    for (const client of others) expect(JSON.parse(await client.next())).toEqual(event)
  })

  it('T-2.5 removes a client from the broadcaster when its connection closes', async () => {
    let onRemoved: () => void = () => {}
    const removed = new Promise<void>((resolve) => {
      onRemoved = resolve
    })
    class RecordingBroadcaster extends SetBroadcaster {
      override remove(client: BroadcastClient): void {
        super.remove(client)
        onRemoved()
      }
    }
    ctx = await startServer({ broadcaster: new RecordingBroadcaster() })
    const client = await ctx.connect()

    client.socket.close()

    await removed
  })

  it('T-2.7 returns 202 when no client is connected', async () => {
    ctx = await startServer()

    const res = await ctx.publish(createdEvent(1))

    expect(res.status).toBe(202)
  })

  it('T-2.8 sends a client that connects later only the later events, with no replay', async () => {
    ctx = await startServer()
    await ctx.publish(createdEvent(1))
    await ctx.publish(createdEvent(2))
    const client = await ctx.connect()

    await ctx.publish(createdEvent(3))

    expect(JSON.parse(await client.next())).toEqual(createdEvent(3))
  })
})
