import { afterEach, describe, expect, it } from 'vitest'
import { SetBroadcaster, type BroadcastClient } from '../src/services/Broadcaster.js'
import { createdEvent } from './events.js'
import { expectNothingDeliveredBefore, startServer, WEB_ORIGIN, type TestClient, type TestServer } from './support.js'

let ctx: TestServer

afterEach(async () => {
  await ctx.close()
})

class CountingBroadcaster extends SetBroadcaster {
  added = 0
  override add(client: BroadcastClient): void {
    this.added += 1
    super.add(client)
  }
}

// Frames on one connection are handled in order, so once the pong is back the server has handled
// everything the client sent before the ping.
async function serverHasHandledEarlierMessages(client: TestClient): Promise<void> {
  const pong = new Promise<void>((resolve) => client.socket.once('pong', () => resolve()))
  client.socket.ping()
  await pong
}

describe('WebSocket origin check', () => {
  it('T-2.24 opens the connection when the Origin equals WEB_ORIGIN', async () => {
    ctx = await startServer()

    expect(await ctx.tryUpgrade('/ws', WEB_ORIGIN)).toBe(101)
  })

  it.each([
    ['another origin', 'http://evil.test'],
    ['WEB_ORIGIN followed by .evil.test', `${WEB_ORIGIN}.evil.test`],
    ['WEB_ORIGIN with a trailing slash', `${WEB_ORIGIN}/`],
    ['WEB_ORIGIN with another port', 'http://localhost:3001'],
    ['the wildcard', '*'],
    ['the string null', 'null'],
  ])('T-2.25 rejects the upgrade with 403 for %s, and opens no connection', async (_name, origin) => {
    const broadcaster = new CountingBroadcaster()
    ctx = await startServer({ broadcaster })

    expect(await ctx.tryUpgrade('/ws', origin)).toBe(403)
    expect(broadcaster.added).toBe(0)
  })

  it('T-2.26 rejects the upgrade with 403 when there is no Origin header, and opens no connection', async () => {
    const broadcaster = new CountingBroadcaster()
    ctx = await startServer({ broadcaster })

    expect(await ctx.tryUpgrade('/ws')).toBe(403)
    expect(broadcaster.added).toBe(0)
  })

  it.each(['/', '/publish', '/ws/extra', '/health'])('T-2.27 rejects an upgrade on %s with 404', async (path) => {
    const broadcaster = new CountingBroadcaster()
    ctx = await startServer({ broadcaster })

    expect(await ctx.tryUpgrade(path, WEB_ORIGIN)).toBe(404)
    expect(broadcaster.added).toBe(0)
  })

  it('T-2.27 returns 404 for another path before it checks the origin', async () => {
    ctx = await startServer()

    expect(await ctx.tryUpgrade('/', 'http://evil.test')).toBe(404)
  })
})

describe('WebSocket is receive only', () => {
  it('T-2.28 does not forward a message from one client to the others, and later publishes reach everyone', async () => {
    ctx = await startServer()
    const sender = await ctx.connect()
    const listener = await ctx.connect()

    sender.socket.send('hello from a client')
    sender.socket.send(JSON.stringify(createdEvent(5)))
    await serverHasHandledEarlierMessages(sender)

    await expectNothingDeliveredBefore(ctx, listener)
    expect(JSON.parse(await sender.next())).toEqual(createdEvent(1000))
  })

  it('T-2.29 closes a client that sends a message over 1 KB, and the others still get the next publish', async () => {
    ctx = await startServer()
    const sender = await ctx.connect()
    const listener = await ctx.connect()
    const closed = new Promise<void>((resolve) => sender.socket.once('close', () => resolve()))

    sender.socket.send('x'.repeat(2048))
    await closed

    await expectNothingDeliveredBefore(ctx, listener)
  })

  it('T-2.29 keeps a client open when its message is within 1 KB', async () => {
    ctx = await startServer()
    const sender = await ctx.connect()

    sender.socket.send('x'.repeat(1024))
    await serverHasHandledEarlierMessages(sender)

    await expectNothingDeliveredBefore(ctx, sender)
  })
})
