import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { WebSocketServer } from 'ws'
import type { Logger } from '../config/logger.js'
import { eventSchema, type Event } from '../domain/eventSchema.js'
import { SetBroadcaster, type Broadcaster } from '../services/Broadcaster.js'
import { ApiError, internalError, invalidRequest, notFound, sendApiError, unauthorized } from './apiError.js'
import { isAuthorized } from './auth.js'
import { readBody } from './readBody.js'

export type RealtimeServerOptions = {
  webOrigin: string
  token: string
  logger: Logger
  broadcaster?: Broadcaster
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
  const wss = new WebSocketServer({ noServer: true })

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
    wss.handleUpgrade(req, socket, head, (ws) => {
      broadcaster.add(ws)
      ws.on('close', () => broadcaster.remove(ws))
      ws.on('error', () => {
        broadcaster.remove(ws)
        ws.terminate()
      })
    })
  })

  return server
}
