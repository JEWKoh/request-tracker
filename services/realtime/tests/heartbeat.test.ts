import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { Heartbeat } from '../src/services/Heartbeat.js'
import { SetBroadcaster } from '../src/services/Broadcaster.js'
import { createdEvent } from './events.js'
import { FakeTimers, startServer, type TestServer } from './support.js'

function fakeClient(readyState: number = WebSocket.OPEN) {
  return { readyState, send: vi.fn(), terminate: vi.fn(), ping: vi.fn() }
}

function setup() {
  const timers = new FakeTimers()
  const broadcaster = new SetBroadcaster()
  const heartbeat = new Heartbeat(broadcaster, { intervalMs: 30_000, timers })
  return { timers, broadcaster, heartbeat }
}

describe('Heartbeat', () => {
  it('T-6.32 pings each open client once per tick and none that is closed', () => {
    const { timers, broadcaster, heartbeat } = setup()
    const open = [fakeClient(), fakeClient(), fakeClient()]
    const closed = fakeClient(WebSocket.CLOSED)
    for (const client of [...open, closed]) {
      broadcaster.add(client)
      heartbeat.add(client)
    }
    heartbeat.start()

    timers.tick()

    for (const client of open) expect(client.ping).toHaveBeenCalledTimes(1)
    expect(closed.ping).not.toHaveBeenCalled()
  })

  it('T-6.33 keeps a client that answers between ticks, over many ticks', () => {
    const { timers, broadcaster, heartbeat } = setup()
    const client = fakeClient()
    broadcaster.add(client)
    heartbeat.add(client)
    heartbeat.start()

    for (let i = 0; i < 10; i++) {
      timers.tick()
      heartbeat.pong(client)
    }

    expect(client.terminate).not.toHaveBeenCalled()
    expect(client.ping).toHaveBeenCalledTimes(10)
  })

  it('T-6.34 terminates and removes a client that did not answer at the second tick, and leaves the others', () => {
    const { timers, broadcaster, heartbeat } = setup()
    const silent = fakeClient()
    const alive = fakeClient()
    for (const client of [silent, alive]) {
      broadcaster.add(client)
      heartbeat.add(client)
    }
    heartbeat.start()

    timers.tick()
    heartbeat.pong(alive)
    expect(silent.terminate).not.toHaveBeenCalled()
    timers.tick()

    expect(silent.terminate).toHaveBeenCalledTimes(1)
    expect(alive.terminate).not.toHaveBeenCalled()
    broadcaster.broadcast('x')
    expect(silent.send).not.toHaveBeenCalled()
    expect(alive.send).toHaveBeenCalledTimes(1)
  })

  it('T-6.35 does not terminate a client added between two ticks at the next tick, but at the one after', () => {
    const { timers, broadcaster, heartbeat } = setup()
    heartbeat.start()
    timers.tick()
    const late = fakeClient()
    broadcaster.add(late)
    heartbeat.add(late)

    timers.tick()
    expect(late.terminate).not.toHaveBeenCalled()
    timers.tick()

    expect(late.terminate).toHaveBeenCalledTimes(1)
  })

  it('T-6.59 releases a client that is removed, whether or not it answered', () => {
    const { heartbeat } = setup()
    const answered = fakeClient()
    const fresh = fakeClient()
    heartbeat.add(answered)
    heartbeat.add(fresh)
    heartbeat.pong(answered)
    expect(heartbeat.tracked).toBe(2)

    heartbeat.remove(answered)
    heartbeat.remove(fresh)

    expect(heartbeat.tracked).toBe(0)
  })

  it('T-6.58 starts one timer at the interval and clears it on stop', () => {
    const { timers, heartbeat } = setup()
    expect(timers.count).toBe(0)

    heartbeat.start()
    expect(timers.count).toBe(1)
    expect(timers.intervals).toEqual([30_000])
    heartbeat.stop()

    expect(timers.count).toBe(0)
  })
})

describe('heartbeat in the server', () => {
  let ctx: TestServer

  afterEach(async () => {
    await ctx.close()
  })

  it('T-6.36 keeps a client that answers pings, closes one that does not', async () => {
    const timers = new FakeTimers()
    ctx = await startServer({ heartbeat: { intervalMs: 30_000, timers } })
    const good = await ctx.connect()
    const silent = await ctx.connect(undefined, { autoPong: false })
    const silentClosed = new Promise<void>((resolve) => silent.socket.once('close', () => resolve()))
    const gotPing = new Promise<void>((resolve) => good.socket.once('ping', () => resolve()))

    timers.tick()
    await gotPing
    // ws has sent its pong before it emits 'ping'. Frames are handled in order, so once the
    // answer to this ping is back the server has handled the pong to its own ping.
    await new Promise<void>((resolve) => {
      good.socket.once('pong', () => resolve())
      good.socket.ping()
    })
    timers.tick()
    await silentClosed

    expect(silent.socket.readyState).toBe(WebSocket.CLOSED)
    expect(good.socket.readyState).toBe(WebSocket.OPEN)
    const event = createdEvent(1)
    expect((await ctx.publish(event)).status).toBe(202)
    expect(JSON.parse(await good.next())).toEqual(event)
  })

  it('T-6.60 releases a client from the heartbeat when it closes normally', async () => {
    const remove = vi.spyOn(Heartbeat.prototype, 'remove')
    try {
      ctx = await startServer()
      const client = await ctx.connect()
      // A socket of an earlier test can finish closing on the server after that test ended.
      remove.mockClear()
      await new Promise<void>((resolve) => {
        client.socket.once('close', () => resolve())
        client.socket.close()
      })
      await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(1))
    } finally {
      remove.mockRestore()
    }
  })

  it('T-6.37 has no timer before listening, and none after close', async () => {
    const timers = new FakeTimers()
    ctx = await startServer({ heartbeat: { intervalMs: 30_000, timers }, listen: false })
    expect(timers.count).toBe(0)

    await new Promise<void>((resolve) => ctx.server.listen(0, '127.0.0.1', resolve))
    expect(timers.count).toBe(1)
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()))

    expect(timers.count).toBe(0)
  })
})
