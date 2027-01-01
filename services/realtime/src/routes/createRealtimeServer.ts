import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer } from 'ws'
import type { Logger } from '../config/logger.js'
import { eventSchema, type Event } from '../domain/eventSchema.js'
import { SetBroadcaster, type Broadcaster } from '../services/Broadcaster.js'
import { Heartbeat, type HeartbeatOptions } from '../services/Heartbeat.js'
import { ApiError, internalError, invalidRequest, notFound, sendApiError, unauthorized } from './apiError.js'
import { isAuthorized } from './auth.js'
import { readBody } from './readBody.js'

export type RealtimeServerOptions = {
  webOrigin: string
  token: string
  logger: Logger
  broadcaster?: Broadcaster
  // Injectable so tests use a fake clock. Defaults to 30 seconds and the real timers.
  heartbeat?: HeartbeatOptions
}

// Answers a rejected upgrade with a status line and closes the socket.
function rejectUpgrade(socket: Duplex, status: string): void {
  socket.on('error', () => socket.destroy())
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy())
}

function parseEvent(req: IncomingMessage, body: string): Event {
  const contentType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
  if (contentType !== 'application/json') throw invalidRequest()
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    throw invalidRequest()
  }
  const parsed = eventSchema.safeParse(json)
  if (!parsed.success) throw invalidRequest()
  return parsed.data
}

export function createRealtimeServer(options: RealtimeServerOptions): Server {
  const { logger } = options
  const broadcaster = options.broadcaster ?? new SetBroadcaster()
  const heartbeat = new Heartbeat(broadcaster, options.heartbeat)
  // Clients only listen. A message over 1 KB closes that client's connection.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 })

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')

    if (req.method === 'GET' && pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ status: 'ok' }))
      return
    }

    if (req.method === 'POST' && pathname === '/publish') {
      // The order is fixed: token (401), body size (413), then the body itself (400).
      if (!isAuthorized(req.headers.authorization, options.token)) throw unauthorized()
      const event = parseEvent(req, await readBody(req))
      broadcaster.broadcast(JSON.stringify(event))
      res.writeHead(202).end()
      return
    }

    sendApiError(res, notFound())
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (!(error instanceof ApiError)) logger.error('Unexpected error', error)
      sendApiError(res, error instanceof ApiError ? error : internalError())
    })
  })

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (pathname !== '/ws') return rejectUpgrade(socket, '404 Not Found')
    // The origin must be exactly WEB_ORIGIN. A missing Origin is rejected too.
    if (req.headers.origin !== options.webOrigin) return rejectUpgrade(socket, '403 Forbidden')
    wss.handleUpgrade(req, socket, head, (ws) => {
      broadcaster.add(ws)
      heartbeat.add(ws)
      ws.on('pong', () => heartbeat.pong(ws))
      ws.on('close', () => {
        broadcaster.remove(ws)
        heartbeat.remove(ws)
      })
      ws.on('error', () => {
        broadcaster.remove(ws)
        heartbeat.remove(ws)
        ws.terminate()
      })
    })
  })

  server.on('listening', () => heartbeat.start())
  server.on('close', () => heartbeat.stop())

  return server
}
