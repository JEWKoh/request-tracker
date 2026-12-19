import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { PORTS, startSystem, type System, WEB_ORIGIN } from '../support/system.js'
import { waitFor } from '../support/waitFor.js'

let system: System | undefined

beforeAll(async () => {
  system = await startSystem()
})

afterAll(async () => {
  await system?.stop()
})

describe('an event created in history arrives on the WebSocket', () => {
  it('T-4.6 the first message a connected client receives equals the 201 body', async () => {
    const messages: string[] = []
    const socket = new WebSocket(`ws://127.0.0.1:${PORTS.realtime}/ws`, { origin: WEB_ORIGIN })
    socket.on('message', (data) => messages.push(data.toString()))
    try {
      await waitFor(() => socket.readyState === WebSocket.OPEN, { timeoutMs: 5_000, description: 'the WebSocket to open' })

      const response = await fetch(`http://127.0.0.1:${PORTS.history}/requests`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: `Live ${randomBytes(4).toString('hex')}`, priority: 'normal', actor: 'Alice' }),
      })
      expect(response.status).toBe(201)
      const created: unknown = await response.json()

      const first = await waitFor(() => messages[0], { timeoutMs: 5_000, description: 'the first WebSocket message' })
      expect(JSON.parse(first)).toEqual(created)
    } finally {
      socket.terminate()
    }
  })
})
