import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Express } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp, FIXED_NOW, makeTempDir, recordingLogger, removeTempDirs, UUID_PATTERN } from './support.js'

let app: Express
let file: string

beforeEach(async () => {
  file = join(await makeTempDir(), 'events.jsonl')
  app = await buildApp(file)
})

afterEach(removeTempDirs)

const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999'

async function createRequest(title: string, extra: Record<string, unknown> = {}) {
  const response = await request(app).post('/requests').send({ title, actor: 'Alice', ...extra }).expect(201)
  return response.body as { id: string; requestId: string; seq: number }
}

async function logText() {
  return readFile(file, 'utf8')
}

describe('GET /health', () => {
  it('T-1.23 returns 200 with exactly { status: "ok" }', async () => {
    const response = await request(app).get('/health')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok' })
  })
})

describe('GET /requests', () => {
  it('T-1.24 returns an empty list and lastSeq 0 for an empty log', async () => {
    const response = await request(app).get('/requests')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ requests: [], lastSeq: 0 })
  })

  it('T-1.25 returns requests in creation order and lastSeq after three creates and an update', async () => {
    const first = await createRequest('First')
    await createRequest('Second')
    await createRequest('Third')
    await request(app).patch(`/requests/${first.requestId}`).send({ actor: 'Bob', changes: { status: 'done' } }).expect(200)

    const response = await request(app).get('/requests')

    expect(response.body.lastSeq).toBe(4)
    expect(response.body.requests.map((r: { title: string }) => r.title)).toEqual(['First', 'Second', 'Third'])
    expect(response.body.requests[0].status).toBe('done')
  })
})

describe('POST /requests', () => {
  it('T-1.26 returns a request.created event with defaults for a title only', async () => {
    const response = await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' })

    expect(response.status).toBe(201)
    expect(response.body).toEqual({
      id: expect.stringMatching(UUID_PATTERN),
      seq: 1,
      requestId: expect.stringMatching(UUID_PATTERN),
      type: 'request.created',
      actor: 'Alice',
      at: FIXED_NOW.toISOString(),
      changes: { title: 'Fix printer', priority: 'normal', status: 'open', assignee: null },
    })
  })

  it('T-1.27 stores a title with surrounding spaces trimmed', async () => {
    const response = await request(app).post('/requests').send({ title: '  Fix printer  ', actor: 'Alice' })

    expect(response.body.changes.title).toBe('Fix printer')
    expect((await request(app).get('/requests')).body.requests[0].title).toBe('Fix printer')
  })

  it.each([
    ['blank after trimming', '   '],
    ['201 characters', 'x'.repeat(201)],
  ])('T-1.28 rejects a title that is %s with 400 invalid_request', async (_name, title) => {
    const response = await request(app).post('/requests').send({ title, actor: 'Alice' })

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
  })
})

describe('PATCH /requests/:id', () => {
  it('T-1.29 returns a request.updated event and the change shows in GET /requests', async () => {
    const { requestId } = await createRequest('Fix printer')

    const response = await request(app).patch(`/requests/${requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } })

    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ type: 'request.updated', requestId, actor: 'Bob', seq: 2, changes: { priority: 'high' } })
    expect((await request(app).get('/requests')).body.requests[0].priority).toBe('high')
  })

  it('T-1.30 returns 404 not_found for an unknown UUID', async () => {
    const response = await request(app).patch(`/requests/${UNKNOWN_ID}`).send({ actor: 'Bob', changes: { priority: 'high' } })

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('not_found')
  })

  it('T-1.31 returns 400 invalid_request for an id that is not a UUID', async () => {
    const response = await request(app).patch('/requests/not-a-uuid').send({ actor: 'Bob', changes: { priority: 'high' } })

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it('T-1.32 returns 400 invalid_request when changes is empty', async () => {
    const { requestId } = await createRequest('Fix printer')

    const response = await request(app).patch(`/requests/${requestId}`).send({ actor: 'Bob', changes: {} })

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it('T-1.33 returns 400 invalid_request and appends nothing when every field equals the current value', async () => {
    const { requestId } = await createRequest('Fix printer')
    const before = await logText()

    const response = await request(app)
      .patch(`/requests/${requestId}`)
      .send({ actor: 'Bob', changes: { title: 'Fix printer', priority: 'normal', status: 'open', assignee: null } })

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
    expect(await logText()).toBe(before)
  })

  it('T-1.34 records changes as sent when one field changes and one does not', async () => {
    const { requestId } = await createRequest('Fix printer')

    const response = await request(app)
      .patch(`/requests/${requestId}`)
      .send({ actor: 'Bob', changes: { priority: 'normal', status: 'done' } })

    expect(response.status).toBe(200)
    expect(response.body.changes).toEqual({ priority: 'normal', status: 'done' })
  })

  it('T-1.35 accepts a null assignee and a padded name stored trimmed, and rejects 51 characters', async () => {
    const { requestId } = await createRequest('Fix printer')
    const patch = (assignee: unknown) => request(app).patch(`/requests/${requestId}`).send({ actor: 'Bob', changes: { assignee } })

    const named = await patch('  Dana  ')
    expect(named.status).toBe(200)
    expect(named.body.changes.assignee).toBe('Dana')

    const cleared = await patch(null)
    expect(cleared.status).toBe(200)
    expect(cleared.body.changes.assignee).toBeNull()

    const tooLong = await patch('x'.repeat(51))
    expect(tooLong.status).toBe(400)
    expect(tooLong.body.error.code).toBe('invalid_request')
  })

  it('T-1.36 returns 401 unauthorized when an Authorization header is present', async () => {
    const { requestId } = await createRequest('Fix printer')

    const response = await request(app)
      .patch(`/requests/${requestId}`)
      .set('Authorization', 'Bearer anything')
      .send({ changes: { assignee: 'on-call' } })

    expect(response.status).toBe(401)
    expect(response.body).toEqual({ error: { code: 'unauthorized', message: 'Unauthorized.' } })
  })
})

describe('GET /requests/:id/events', () => {
  it('T-1.37 returns only this request\'s events in seq order', async () => {
    const a = await createRequest('A')
    const b = await createRequest('B')
    await request(app).patch(`/requests/${a.requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } }).expect(200)
    await request(app).patch(`/requests/${b.requestId}`).send({ actor: 'Bob', changes: { priority: 'low' } }).expect(200)
    await request(app).patch(`/requests/${a.requestId}`).send({ actor: 'Alice', changes: { status: 'done' } }).expect(200)

    const response = await request(app).get(`/requests/${a.requestId}/events`)

    expect(response.status).toBe(200)
    expect(response.body.map((e: { seq: number }) => e.seq)).toEqual([1, 3, 5])
    expect(response.body.every((e: { requestId: string }) => e.requestId === a.requestId)).toBe(true)
  })

  it('T-1.38 returns 404 not_found for an unknown UUID and 400 invalid_request for a non-UUID', async () => {
    const unknown = await request(app).get(`/requests/${UNKNOWN_ID}/events`)
    const malformed = await request(app).get('/requests/not-a-uuid/events')

    expect(unknown.status).toBe(404)
    expect(unknown.body.error.code).toBe('not_found')
    expect(malformed.status).toBe(400)
    expect(malformed.body.error.code).toBe('invalid_request')
  })
})

describe('POST /requests/:id/undo', () => {
  it('T-1.39 returns a request.undone event that undoes the update, and the request is restored', async () => {
    const { requestId } = await createRequest('Fix printer')
    const update = (await request(app).patch(`/requests/${requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } })).body

    const response = await request(app).post(`/requests/${requestId}/undo`).send({ actor: 'Alice' })

    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ type: 'request.undone', requestId, actor: 'Alice', undoes: update.id, changes: { priority: 'normal' } })
    expect((await request(app).get('/requests')).body.requests[0].priority).toBe('normal')
  })

  it('T-1.40 returns 409 nothing_to_undo for a request that was only created', async () => {
    const { requestId } = await createRequest('Fix printer')

    const response = await request(app).post(`/requests/${requestId}/undo`).send({ actor: 'Alice' })

    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('nothing_to_undo')
  })

  it('T-1.41 returns 404 not_found for an unknown UUID', async () => {
    const response = await request(app).post(`/requests/${UNKNOWN_ID}/undo`).send({ actor: 'Alice' })

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('not_found')
  })
})

describe('history errors', () => {
  it('T-1.42 returns 400 invalid_request as ApiError JSON for a malformed JSON body', async () => {
    const response = await request(app).post('/requests').set('Content-Type', 'application/json').send('{"title": ')

    expect(response.status).toBe(400)
    expect(response.type).toBe('application/json')
    expect(response.body).toEqual({ error: { code: 'invalid_request', message: 'The request is invalid.' } })
  })

  const INVALID_REQUEST = { error: { code: 'invalid_request', message: 'The request is invalid.' } }

  it('T-1.108 returns 400 invalid_request, and logs no unexpected error, for an id that cannot be decoded', async () => {
    const logger = recordingLogger()
    const app = await buildApp(file, { logger })

    const response = await request(app).get('/requests/%E0%A4%A/events')

    expect(response.status).toBe(400)
    expect(response.body).toEqual(INVALID_REQUEST)
    expect(logger.errors).toEqual([])
  })

  it('T-1.109 returns 400 invalid_request, and logs no unexpected error, for an unsupported charset', async () => {
    const logger = recordingLogger()
    const app = await buildApp(file, { logger })

    const response = await request(app)
      .post('/requests')
      .set('Content-Type', 'application/json; charset=latin1')
      .send('{"title":"Fix printer","actor":"Alice"}')

    expect(response.status).toBe(400)
    expect(response.body).toEqual(INVALID_REQUEST)
    expect(logger.errors).toEqual([])
  })

  it('T-1.110 returns 400 invalid_request, and logs no unexpected error, for an unknown Content-Encoding', async () => {
    const logger = recordingLogger()
    const app = await buildApp(file, { logger })

    const response = await request(app)
      .post('/requests')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'rot13')
      .send('{"title":"Fix printer","actor":"Alice"}')

    expect(response.status).toBe(400)
    expect(response.body).toEqual(INVALID_REQUEST)
    expect(logger.errors).toEqual([])
  })

  it('T-1.43 returns 400, not 404, for an invalid body sent to an unknown id', async () => {
    const response = await request(app).patch(`/requests/${UNKNOWN_ID}`).send({ actor: 'Bob', changes: {} })

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it('T-1.44 returns 404 not_found as ApiError JSON for an unmatched route', async () => {
    const response = await request(app).get('/nothing-here')

    expect(response.status).toBe(404)
    expect(response.type).toBe('application/json')
    expect(response.body).toEqual({ error: { code: 'not_found', message: 'Not found.' } })
  })

  it.each([
    ['DELETE', `/requests/${UNKNOWN_ID}`],
    ['PUT', '/requests'],
    ['GET', '/very/distinctive/path-7f3a'],
  ])('T-1.95 returns 404 not_found for %s %s without repeating the path', async (method, path) => {
    const response = await request(app)[method.toLowerCase() as 'get' | 'put' | 'delete'](path)

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('not_found')
    expect(response.body.error.message).not.toContain('distinctive')
    expect(response.body.error.message).not.toContain('requests')
  })
})
