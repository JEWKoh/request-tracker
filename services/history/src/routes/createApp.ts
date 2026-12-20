import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import cors from 'cors'
import express, { type Express } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import type { z } from 'zod'
import { consoleLogger, type Logger } from '../config/logger.js'
import { assertDraftsMatchLog, foldDrafts } from '../domain/draft.js'
import { JsonlDeliveredLog } from '../repositories/JsonlDeliveredLog.js'
import { JsonlDraftStore } from '../repositories/JsonlDraftStore.js'
import { type EventFiles, JsonlEventStore } from '../repositories/JsonlEventStore.js'
import { DraftService } from '../services/DraftService.js'
import type { EventPublisher } from '../services/EventPublisher.js'
import { Outbox, realTimers, type Timers } from '../services/Outbox.js'
import type { WorkflowDelivery } from '../services/WorkflowDelivery.js'
import { type Clock, TrackerService } from '../services/TrackerService.js'
import { ApiError, createErrorHandler, forbidden, invalidRequest, notFound, unauthorized } from './apiError.js'
import { isAuthorized } from './auth.js'
import { createDraftBody, createRequestBody, draftId, mergeDraftBody, requestId, undoBody, updateDraftBody, updateRequestBody, workflowUpdateBody } from './schemas.js'

export type AppOptions = {
  webOrigin: string
  workflowToHistoryToken: string
  publisher: EventPublisher
  delivery: WorkflowDelivery
  dataFile?: string
  deliveredFile?: string
  draftsFile?: string
  // The file operations of the event log and of the drafts file. Tests pass their own, to make a write fail.
  files?: EventFiles
  draftFiles?: EventFiles
  timers?: Timers
  rateLimit?: { limit: number; windowMs: number }
  clock?: Clock
  newId?: () => string
  logger?: Logger
}

// services/history/data/events.jsonl, delivered.jsonl and drafts.jsonl, resolved from the package folder.
const DEFAULT_DATA_FILE = fileURLToPath(new URL('../../data/events.jsonl', import.meta.url))
const DEFAULT_DELIVERED_FILE = fileURLToPath(new URL('../../data/delivered.jsonl', import.meta.url))
const DEFAULT_DRAFTS_FILE = fileURLToPath(new URL('../../data/drafts.jsonl', import.meta.url))

// Who sent the request, decided from the Authorization header before the body is read.
type Caller = 'browser' | 'workflow'

function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body)
  if (!result.success) throw invalidRequest()
  return result.data
}

export async function createApp(options: AppOptions): Promise<Express> {
  const logger = options.logger ?? consoleLogger
  const limits = options.rateLimit ?? { limit: 60, windowMs: 60_000 }
  const store = await JsonlEventStore.open(options.dataFile ?? DEFAULT_DATA_FILE, logger, options.files)
  const delivered = await JsonlDeliveredLog.open(options.deliveredFile ?? DEFAULT_DELIVERED_FILE, logger)
  const draftStore = await JsonlDraftStore.open(options.draftsFile ?? DEFAULT_DRAFTS_FILE, logger, options.draftFiles)
  // Stops the start, as a corrupt line does, when a draft names a request or an event that the log does not have.
  assertDraftsMatchLog(foldDrafts(draftStore.readAll()), store.readAll())
  const outbox = new Outbox(store, delivered, options.delivery, options.timers ?? realTimers, logger)
  const service = new TrackerService(store, options.clock ?? { now: () => new Date() }, options.newId ?? randomUUID, options.publisher, outbox)
  const drafts = new DraftService(service, store, draftStore, options.clock ?? { now: () => new Date() }, options.newId ?? randomUUID)
  outbox.start()

  const app = express()
  // The order of these middleware is the check order in SPEC.md section 5.
  app.use(helmet())
  app.use(cors({ origin: (origin, callback) => callback(null, origin === options.webOrigin ? options.webOrigin : false) }))
  // Open to any caller, so it is answered before the caller is identified. Express matches /HEALTH and /health/
  // to this route as well, so no path is compared by hand.
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })
  app.use(
    rateLimit({
      limit: limits.limit,
      windowMs: limits.windowMs,
      standardHeaders: false,
      legacyHeaders: false,
      skip: (req) => req.method !== 'POST' && req.method !== 'PATCH',
      handler: (_req, _res, next) => next(new ApiError(429, 'rate_limited', 'Too many changes. Try again in a minute.')),
    }),
  )
  // Before the body is read: the caller is identified by its token, never by where it comes from.
  app.use((req, res, next) => {
    const header = req.headers.authorization
    res.locals.caller = 'browser' satisfies Caller
    if (header === undefined) return next()
    const isWorkflow = isAuthorized(header, options.workflowToHistoryToken)
    if (req.method === 'PATCH') {
      if (!isWorkflow) return next(unauthorized())
      res.locals.caller = 'workflow' satisfies Caller
      return next()
    }
    // The workflow token may only be used on PATCH. The health check never gets here.
    if (isWorkflow) return next(forbidden())
    // Any other header on any other endpoint is handled as in Part 1.
    next()
  })
  // The Part 5 POST endpoints accept no Authorization header except the workflow token, which the middleware above has
  // already answered with 403. Any other header is a 401, before the body is read.
  app.post(['/requests/:id/drafts', '/drafts/:draftId/merge'], (req, _res, next) => next(req.headers.authorization === undefined ? undefined : unauthorized()))
  // A workflow caller may not edit a draft. This is answered before the body is read, so a malformed or an
  // oversized body gets 403, as on the two POST endpoints above. Any other caller goes on to the body.
  app.patch('/drafts/:draftId', (_req, res, next) => next(res.locals.caller === 'workflow' ? forbidden() : undefined))
  app.use(express.json({ limit: '10kb' }))

  app.get('/requests', (_req, res) => {
    res.json(service.listRequests())
  })

  app.post('/requests', async (req, res) => {
    const body = parse(createRequestBody, req.body)
    res.status(201).json(await service.createRequest(body))
  })

  app.patch('/requests/:id', async (req, res) => {
    const id = parse(requestId, req.params.id)
    if (res.locals.caller === 'workflow') {
      const body = parse(workflowUpdateBody, req.body)
      res.json(await service.updateAsWorkflow(id, body.changes))
      return
    }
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

  app.post('/requests/:id/drafts', async (req, res) => {
    const id = parse(requestId, req.params.id)
    const body = parse(createDraftBody, req.body)
    res.status(201).json(await drafts.create(id, body))
  })

  app.post('/drafts/:draftId/merge', async (req, res) => {
    const id = parse(draftId, req.params.draftId)
    const body = parse(mergeDraftBody, req.body)
    res.json(await drafts.merge(id, body))
  })

  app.patch('/drafts/:draftId', async (req, res) => {
    const id = parse(draftId, req.params.draftId)
    const body = parse(updateDraftBody, req.body)
    res.json(await drafts.edit(id, body))
  })

  // Anything above that did not match: an unknown route or an unsupported method.
  app.use((_req, _res, next) => next(notFound()))
  app.use(createErrorHandler(logger))
  return app
}
