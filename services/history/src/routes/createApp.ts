import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import express, { type Express } from 'express'
import type { z } from 'zod'
import { consoleLogger, type Logger } from '../config/logger.js'
import { JsonlEventStore } from '../repositories/JsonlEventStore.js'
import { type Clock, TrackerService } from '../services/TrackerService.js'
import { ApiError, errorHandler, invalidRequest, notFound } from './apiError.js'
import { createRequestBody, requestId, undoBody, updateRequestBody } from './schemas.js'

export type AppOptions = {
  dataFile?: string
  clock?: Clock
  newId?: () => string
  logger?: Logger
}

// services/history/data/events.jsonl, resolved from the package folder.
const DEFAULT_DATA_FILE = fileURLToPath(new URL('../../data/events.jsonl', import.meta.url))

function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body)
  if (!result.success) throw invalidRequest()
  return result.data
}

export async function createApp(options: AppOptions = {}): Promise<Express> {
  const store = await JsonlEventStore.open(options.dataFile ?? DEFAULT_DATA_FILE, options.logger ?? consoleLogger)
  const service = new TrackerService(store, options.clock ?? { now: () => new Date() }, options.newId ?? randomUUID)

  const app = express()
  // Before the body is read: a browser edit never carries credentials (SPEC.md section 5).
  app.use((req, _res, next) => {
    if (req.method === 'PATCH' && req.headers.authorization !== undefined) {
      return next(new ApiError(401, 'unauthorized', 'Unauthorized.'))
    }
    next()
  })
  app.use(express.json())

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.get('/requests', (_req, res) => {
    res.json(service.listRequests())
  })

  app.post('/requests', async (req, res) => {
    const body = parse(createRequestBody, req.body)
    res.status(201).json(await service.createRequest(body))
  })

  app.patch('/requests/:id', async (req, res) => {
    const id = parse(requestId, req.params.id)
    const body = parse(updateRequestBody, req.body)
    res.json(await service.updateRequest(id, body))
  })

  app.get('/requests/:id/events', (req, res) => {
    res.json(service.listEvents(parse(requestId, req.params.id)))
  })

  app.post('/requests/:id/undo', async (req, res) => {
    const id = parse(requestId, req.params.id)
    const body = parse(undoBody, req.body)
    res.json(await service.undo(id, body.actor))
  })

  // Anything above that did not match: an unknown route or an unsupported method.
  app.use((_req, _res, next) => next(notFound()))
  app.use(errorHandler)
  return app
}
