import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Express } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp, makeTempDir, recordingLogger, recordingPublisher, removeTempDirs, WORKFLOW_TOKEN } from './support.js'

let file: string

beforeEach(async () => {
  file = join(await makeTempDir(), 'events.jsonl')
})

afterEach(removeTempDirs)

const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999'
const OVERSIZED = 'x'.repeat(11 * 1024)
// Other links' tokens. history never loads HISTORY_TO_WORKFLOW_TOKEN for PATCH, and the
// realtime token is only sent by history, so both must be refused here.
const HISTORY_TO_WORKFLOW_TOKEN = randomBytes(32).toString('hex')
const HISTORY_TO_REALTIME_TOKEN = randomBytes(32).toString('hex')
const ASSIGN = { changes: { assignee: 'on-call' } }

function asWorkflow(token = WORKFLOW_TOKEN) {
  return `Bearer ${token}`
}

async function createRequest(app: Express, priority: 'low' | 'normal' | 'high' = 'high'): Promise<string> {
  const response = await request(app).post('/requests').send({ title: 'Fix printer', priority, actor: 'Alice' }).expect(201)
  return response.body.requestId
}

async function logLines(): Promise<{ seq: number; actor: string; changes: Record<string, unknown> }[]> {
  return (await readFile(file, 'utf8'))
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line))
}

function patchAsWorkflow(app: Express, id: string, body: unknown = ASSIGN, token = WORKFLOW_TOKEN) {
  return request(app).patch(`/requests/${id}`).set('Authorization', asWorkflow(token)).send(body as object)
}

describe('PATCH /requests/:id with the workflow token', () => {
  it('T-3.64 assigns a high priority, unassigned request to on-call as workflow, appended once and published once', async () => {
    const publisher = recordingPublisher()
    const app = await buildApp(file, { publisher })
    const id = await createRequest(app)
    publisher.published.length = 0

    const response = await patchAsWorkflow(app, id)

    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ type: 'request.updated', requestId: id, actor: 'workflow', seq: 2, changes: { assignee: 'on-call' } })
    expect(await logLines()).toHaveLength(2)
    expect(publisher.published).toEqual([response.body])
  })

  it('T-3.64 accepts on-call with spaces around it and stores it trimmed', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app)

    const response = await patchAsWorkflow(app, id, { changes: { assignee: '  on-call  ' } })

    expect(response.status).toBe(200)
    expect(response.body.changes).toEqual({ assignee: 'on-call' })
  })

  it('T-3.65 returns 409 precondition_failed, not 400, for a request already assigned to on-call, and appends nothing', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app)
    await patchAsWorkflow(app, id).expect(200)

    const response = await patchAsWorkflow(app, id)

    expect(response.status).toBe(409)
    expect(response.body).toEqual({
      error: { code: 'precondition_failed', message: 'The request is no longer high priority and unassigned.' },
    })
    expect(await logLines()).toHaveLength(2)
  })

  it('T-3.66 returns 409 for a request assigned to Bob, and appends nothing', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app)
    await request(app).patch(`/requests/${id}`).send({ actor: 'Bob', changes: { assignee: 'Bob' } }).expect(200)

    const response = await patchAsWorkflow(app, id)

    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('precondition_failed')
    expect(await logLines()).toHaveLength(2)
  })

  it.each([['normal' as const], ['low' as const]])('T-3.66 returns 409 for a request with %s priority, and appends nothing', async (priority) => {
    const app = await buildApp(file)
    const id = await createRequest(app, priority)

    const response = await patchAsWorkflow(app, id)

    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('precondition_failed')
    expect(await logLines()).toHaveLength(1)
  })

  it('T-3.66 returns 409 for a request that was high priority and is now normal', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app)
    await request(app).patch(`/requests/${id}`).send({ actor: 'Bob', changes: { priority: 'normal' } }).expect(200)

    const response = await patchAsWorkflow(app, id)

    expect(response.status).toBe(409)
    expect(await logLines()).toHaveLength(2)
  })

  it.each([
    ['priority', { priority: 'low' }],
    ['title', { title: 'Something else' }],
    ['status', { status: 'done' }],
    ['assignee Bob', { assignee: 'Bob' }],
    ['assignee null', { assignee: null }],
    ['on-call plus another field', { assignee: 'on-call', status: 'in_progress' }],
  ])('T-3.67 returns 403 forbidden for changes with %s, and appends nothing', async (_name, changes) => {
    const app = await buildApp(file)
    const id = await createRequest(app)

    const response = await patchAsWorkflow(app, id, { changes })

    expect(response.status).toBe(403)
    expect(response.body).toEqual({ error: { code: 'forbidden', message: 'Not permitted.' } })
    expect(await logLines()).toHaveLength(1)
  })

  it.each([
    ['actor in the body', { actor: 'Alice', changes: { assignee: 'on-call' } }],
    ['actor workflow in the body', { actor: 'workflow', changes: { assignee: 'on-call' } }],
    ['another field in the body', { changes: { assignee: 'on-call' }, extra: true }],
    ['empty changes', { changes: {} }],
    ['no changes', {}],
  ])('T-3.68 returns 400 invalid_request for %s', async (_name, body) => {
    const app = await buildApp(file)
    const id = await createRequest(app)

    const response = await patchAsWorkflow(app, id, body)

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
    expect(await logLines()).toHaveLength(1)
  })

  it('T-3.68 returns 400 invalid_request for a non-UUID id', async () => {
    const app = await buildApp(file)

    const response = await patchAsWorkflow(app, 'not-a-uuid')

    expect(response.status).toBe(400)
  })
})

describe('workflow PATCH check order', () => {
  it('T-3.69 returns 404, not 403, for a forbidden change to an unknown id', async () => {
    const app = await buildApp(file)

    const response = await patchAsWorkflow(app, UNKNOWN_ID, { changes: { priority: 'low' } })

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('not_found')
  })

  it('T-3.70 returns 403, not 409, for a forbidden change to a request that is not high priority', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app, 'normal')

    const response = await patchAsWorkflow(app, id, { changes: { assignee: 'Bob' } })

    expect(response.status).toBe(403)
  })

  it('T-3.71 returns 401 for a wrong token with an invalid body and with an 11 KB body', async () => {
    const app = await buildApp(file)
    const wrong = randomBytes(32).toString('hex')

    const invalid = await request(app)
      .patch(`/requests/${UNKNOWN_ID}`)
      .set('Authorization', asWorkflow(wrong))
      .set('Content-Type', 'application/json')
      .send('{not json')
    const oversized = await patchAsWorkflow(app, UNKNOWN_ID, { changes: { title: OVERSIZED } }, wrong)

    expect(invalid.status).toBe(401)
    expect(invalid.body).toEqual({ error: { code: 'unauthorized', message: 'Unauthorized.' } })
    expect(oversized.status).toBe(401)
  })

  it.each([
    ['a wrong token', asWorkflow(randomBytes(32).toString('hex'))],
    ['a wrong token of a different length', asWorkflow('short')],
    ['HISTORY_TO_WORKFLOW_TOKEN', asWorkflow(HISTORY_TO_WORKFLOW_TOKEN)],
    ['HISTORY_TO_REALTIME_TOKEN', asWorkflow(HISTORY_TO_REALTIME_TOKEN)],
    ['Basic <token>', `Basic ${WORKFLOW_TOKEN}`],
    ['Bearer with no token', 'Bearer '],
    ['the token with no scheme', WORKFLOW_TOKEN],
    ['two spaces after Bearer', `Bearer  ${WORKFLOW_TOKEN}`],
    ['an empty header', ''],
  ])('T-3.72 returns 401 for %s', async (_name, header) => {
    const app = await buildApp(file)
    const id = await createRequest(app)

    const response = await request(app).patch(`/requests/${id}`).set('Authorization', header).send(ASSIGN)

    expect(response.status).toBe(401)
    expect(response.body.error.code).toBe('unauthorized')
    expect(await logLines()).toHaveLength(1)
  })

  it('T-3.73 handles a PATCH with no Authorization header as a browser edit', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app)

    const edit = await request(app).patch(`/requests/${id}`).send({ actor: 'Bob', changes: { assignee: 'on-call' } })
    const asWorkflowActor = await request(app).patch(`/requests/${id}`).send({ actor: 'workflow', changes: { status: 'done' } })
    const noActor = await request(app).patch(`/requests/${id}`).send(ASSIGN)

    expect(edit.status).toBe(200)
    expect(edit.body.actor).toBe('Bob')
    expect(asWorkflowActor.status).toBe(400)
    expect(noActor.status).toBe(400)
  })

  it('T-3.74 counts workflow PATCH calls toward the rate limit', async () => {
    const app = await buildApp(file, { rateLimit: { limit: 2, windowMs: 60_000 } })
    const id = await createRequest(app)

    await patchAsWorkflow(app, id).expect(200)
    const third = await patchAsWorkflow(app, id)

    expect(third.status).toBe(429)
    expect(third.body.error.code).toBe('rate_limited')
  })
})

describe('the workflow token on other endpoints', () => {
  it('T-3.75 returns 403 forbidden on every other endpoint, before the body is read', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app)
    const auth = asWorkflow()

    const responses = await Promise.all([
      request(app).get('/requests').set('Authorization', auth),
      request(app).post('/requests').set('Authorization', auth).send({ title: 'From workflow', actor: 'Alice' }),
      request(app).post('/requests').set('Authorization', auth).set('Content-Type', 'application/json').send('{not json'),
      request(app).post('/requests').set('Authorization', auth).send({ title: OVERSIZED, actor: 'Alice' }),
      request(app).get(`/requests/${id}/events`).set('Authorization', auth),
      request(app).post(`/requests/${id}/undo`).set('Authorization', auth).send({ actor: 'Alice' }),
      request(app).post(`/requests/${id}/undo`).set('Authorization', auth).set('Content-Type', 'application/json').send('{not json'),
    ])

    for (const response of responses) {
      expect(response.status).toBe(403)
      expect(response.body).toEqual({ error: { code: 'forbidden', message: 'Not permitted.' } })
    }
    expect(await logLines()).toHaveLength(1)
  })

  it('T-3.76 returns 200 on GET /health with the workflow token', async () => {
    const app = await buildApp(file)

    const response = await request(app).get('/health').set('Authorization', asWorkflow())

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok' })
  })

  it('T-3.77 returns 401 for a wrong token on POST /requests, as for any header on a POST (Part 6 rule, was 201)', async () => {
    const app = await buildApp(file)

    const response = await request(app)
      .post('/requests')
      .set('Authorization', asWorkflow(randomBytes(32).toString('hex')))
      .send({ title: 'Fix printer', actor: 'Alice' })

    expect(response.status).toBe(401)
    expect(response.body).toEqual({ error: { code: 'unauthorized', message: 'Unauthorized.' } })
  })
})

describe('workflow caller logs', () => {
  it('T-3.79 puts no token in any log line or response for the T-3.64 to T-3.77 cases', async () => {
    const logger = recordingLogger()
    const app = await buildApp(file, { logger, rateLimit: { limit: 1000, windowMs: 60_000 } })
    const high = await createRequest(app)
    const normal = await createRequest(app, 'normal')
    const tokens = [WORKFLOW_TOKEN, HISTORY_TO_WORKFLOW_TOKEN, HISTORY_TO_REALTIME_TOKEN]

    const responses = [
      await patchAsWorkflow(app, high),
      await patchAsWorkflow(app, high),
      await patchAsWorkflow(app, normal),
      await patchAsWorkflow(app, normal, { changes: { title: 'x' } }),
      await patchAsWorkflow(app, normal, { actor: 'Alice', changes: { assignee: 'on-call' } }),
      await patchAsWorkflow(app, UNKNOWN_ID, { changes: { priority: 'low' } }),
      await patchAsWorkflow(app, UNKNOWN_ID, { changes: { title: OVERSIZED } }, HISTORY_TO_WORKFLOW_TOKEN),
      await patchAsWorkflow(app, high, ASSIGN, HISTORY_TO_REALTIME_TOKEN),
      await request(app).patch(`/requests/${high}`).set('Authorization', `Basic ${WORKFLOW_TOKEN}`).send(ASSIGN),
      await request(app).get('/requests').set('Authorization', asWorkflow()),
      await request(app).post('/requests').set('Authorization', asWorkflow(HISTORY_TO_WORKFLOW_TOKEN)).send({ title: 'A', actor: 'Alice' }),
      await request(app).get('/health').set('Authorization', asWorkflow()),
    ]

    const logged = JSON.stringify([logger.warnings, logger.errors])
    for (const token of tokens) {
      expect(logged).not.toContain(token)
      for (const response of responses) {
        expect(response.text).not.toContain(token)
        expect(JSON.stringify(response.headers)).not.toContain(token)
      }
    }
  })
})
