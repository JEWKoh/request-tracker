import { randomBytes } from 'node:crypto'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect } from 'vitest'
import { WebSocket } from 'ws'
import type { Logger } from '../src/config/logger.js'
import type { Broadcaster } from '../src/services/Broadcaster.js'
import { createRealtimeServer } from '../src/routes/createRealtimeServer.js'
import { createdEvent } from './events.js'

export const WEB_ORIGIN = 'http://localhost:3000'

export type RecordingLogger = Logger & { lines: string[] }

export function recordingLogger(): RecordingLogger {
  const lines: string[] = []
  return {
    lines,
    warn: (message) => lines.push(message),
    error: (message, error) => lines.push(`${message} ${String(error)}`),
  }
}

// A WebSocket client that keeps every message it receives, so a test can wait for the next one.
export class TestClient {
  private readonly received: string[] = []
  private waiting: ((message: string) => void) | undefined

  constructor(readonly socket: WebSocket) {
    socket.on('message', (data) => {
      const message = data.toString()
      if (this.waiting) {
        const resolve = this.waiting
        this.waiting = undefined
        resolve(message)
      } else {
        this.received.push(message)
      }
    })
  }

  next(): Promise<string> {
    const message = this.received.shift()
    if (message !== undefined) return Promise.resolve(message)
    return new Promise((resolve) => {
      this.waiting = resolve
    })
  }
}

export type TestServer = {
  server: Server
  url: string
  token: string
  logger: RecordingLogger
  // Sends the event as JSON. By default it sends this server's token.
  publish(body: unknown, headers?: Record<string, string>): Promise<Response>
  // Sends the text as it is, with exactly the given headers.
  postRaw(body: string, headers: Record<string, string>): Promise<Response>
  connect(origin?: string): Promise<TestClient>
  // Tries a WebSocket upgrade and returns the HTTP status: 101 when it opens. Sends no Origin when none is given.
  tryUpgrade(path: string, origin?: string): Promise<number>
  close(): Promise<void>
}

export function randomToken(): string {
  return randomBytes(32).toString('hex')
}

export async function startServer(options: { broadcaster?: Broadcaster; token?: string } = {}): Promise<TestServer> {
  const token = options.token ?? randomToken()
  const logger = recordingLogger()
  const server = createRealtimeServer({ webOrigin: WEB_ORIGIN, token, logger, broadcaster: options.broadcaster })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const url = `http://127.0.0.1:${port}`
  const clients: WebSocket[] = []

  return {
    server,
    url,
    token,
    logger,
    publish: (body, headers = { authorization: `Bearer ${token}` }) =>
      fetch(`${url}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
    postRaw: (body, headers) => fetch(`${url}/publish`, { method: 'POST', headers, body }),
    connect: async (origin = WEB_ORIGIN) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { origin } })
      clients.push(socket)
      const client = new TestClient(socket)
      await new Promise<void>((resolve, reject) => {
        socket.once('open', () => resolve())
        socket.once('error', reject)
      })
      return client
    },
    tryUpgrade: (path, origin) =>
      new Promise((resolve, reject) => {
        const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, origin === undefined ? {} : { headers: { origin } })
        clients.push(socket)
        socket.once('open', () => resolve(101))
        socket.once('unexpected-response', (_req, res) => {
          res.resume()
          resolve(res.statusCode ?? 0)
        })
        socket.once('error', reject)
      }),
    close: async () => {
      for (const socket of clients) socket.terminate()
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

// Proves nothing was delivered earlier: a valid event published now is the first message the client gets.
export async function expectNothingDeliveredBefore(ctx: TestServer, client: TestClient): Promise<void> {
  const marker = createdEvent(1000)
  expect((await ctx.publish(marker)).status).toBe(202)
  expect(JSON.parse(await client.next())).toEqual(marker)
}
