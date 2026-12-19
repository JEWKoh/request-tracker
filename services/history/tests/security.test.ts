import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Express } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp, makeTempDir, recordingLogger, removeTempDirs, WEB_ORIGIN } from './support.js'

let dir: string
let file: string

beforeEach(async () => {
  dir = await makeTempDir()
  file = join(dir, 'events.jsonl')
})

afterEach(removeTempDirs)

const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999'
const OVERSIZED = 'x'.repeat(11 * 1024)

async function createRequest(app: Express): Promise<string> {
  const response = await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)
  return response.body.requestId
}

describe('history validation', () => {
  it('T-1.45 rejects an unknown field in each write body and in changes with 400 invalid_request', async () => {
    const app = await buildApp(file)
    const id = await createRequest(app)

    const responses = await Promise.all([
      request(app).post('/requests').send({ title: 'A', actor: 'Alice', extra: 1 }),
      request(app).patch(`/requests/${id}`).send({ actor: 'Bob', changes: { priority: 'high' }, extra: 1 }),
      request(app).patch(`/requests/${id}`).send({ actor: 'Bob', changes: { priority: 'high', color: 'red' } }),
      request(app).patch(`/requests/${id}`).send({ actor: 'Bob', changes: { id: UNKNOWN_ID } }),
      request(app).post(`/requests/${id}/undo`).send({ actor: 'Alice', extra: 1 }),
    ])

    for (const response of responses) {
      expect(response.status).toBe(400)
      expect(response.body.error.code).toBe('invalid_request')
    }
  })

  it('T-1.46 rejects a body over 10 KB with 413 payload_too_large', async () => {
    const app = await buildApp(file)

    const response = await request(app).post('/requests').send({ title: OVERSIZED, actor: 'Alice' })

    expect(response.status).toBe(413)
    expect(response.body).toEqual({ error: { code: 'payload_too_large', message: 'The request body is too large.' } })
  })

  it.each([
    ['workflow', 'workflow'],
    ['Carol', 'Carol'],
    ['missing', undefined],
  ])('T-1.47 rejects an actor that is %s on each write with 400 invalid_request', async (_name, actor) => {
    const app = await buildApp(file)
    const id = await createRequest(app)

    const responses = await Promise.all([
      request(app).post('/requests').send({ title: 'A', actor }),
      request(app).patch(`/requests/${id}`).send({ actor, changes: { priority: 'high' } }),
      request(app).post(`/requests/${id}/undo`).send({ actor }),
    ])

    for (const response of responses) {
      expect(response.status).toBe(400)
      expect(response.body.error.code).toBe('invalid_request')
    }
  })
})

describe('CORS', () => {
  it('T-1.48 allows WEB_ORIGIN, sends no allow-origin header for another origin, and never sends *', async () => {
    const app = await buildApp(file)

    const allowed = await request(app).get('/health').set('Origin', WEB_ORIGIN)
    const other = await request(app).get('/health').set('Origin', 'http://evil.example')
    const preflight = await request(app)
      .options('/requests')
      .set('Origin', 'http://evil.example')
      .set('Access-Control-Request-Method', 'POST')

    expect(allowed.headers['access-control-allow-origin']).toBe(WEB_ORIGIN)
    expect(other.headers['access-control-allow-origin']).toBeUndefined()
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('rate limit', () => {
  const rateLimit = { limit: 2, windowMs: 60_000 }

  it('T-1.49 returns 429 rate_limited on the third write, and does not count GET requests', async () => {
    const app = await buildApp(file, { rateLimit })

    for (let i = 0; i < 5; i++) await request(app).get('/requests').expect(200)
    await request(app).post('/requests').send({ title: 'One', actor: 'Alice' }).expect(201)
    await request(app).post('/requests').send({ title: 'Two', actor: 'Alice' }).expect(201)
    const third = await request(app).post('/requests').send({ title: 'Three', actor: 'Alice' })

    expect(third.status).toBe(429)
    expect(third.body).toEqual({ error: { code: 'rate_limited', message: 'Too many changes. Try again in a minute.' } })
    await request(app).get('/requests').expect(200)
  })

  it('T-1.50 returns 429, not 400, when over the limit with an invalid body', async () => {
    const app = await buildApp(file, { rateLimit })
    await request(app).post('/requests').send({ title: 'One', actor: 'Alice' }).expect(201)
    await request(app).post('/requests').send({ title: 'Two', actor: 'Alice' }).expect(201)

    const response = await request(app).post('/requests').send({ title: '', actor: 'Nobody' })

    expect(response.status).toBe(429)
  })
})

describe('history check order', () => {
  it('T-1.96 returns 401 before 413 for a PATCH with an Authorization header and an oversized body', async () => {
    const app = await buildApp(file)

    const response = await request(app)
      .patch(`/requests/${UNKNOWN_ID}`)
      .set('Authorization', 'Bearer anything')
      .send({ changes: { title: OVERSIZED } })

    expect(response.status).toBe(401)
    expect(response.body.error.code).toBe('unauthorized')
  })

  it('T-1.96 returns 429 before 401 for a PATCH with an Authorization header over the rate limit', async () => {
    const app = await buildApp(file, { rateLimit: { limit: 1, windowMs: 60_000 } })
    await request(app).post('/requests').send({ title: 'One', actor: 'Alice' }).expect(201)

    const response = await request(app)
      .patch(`/requests/${UNKNOWN_ID}`)
      .set('Authorization', 'Bearer anything')
      .send({ changes: { priority: 'high' } })

    expect(response.status).toBe(429)
  })

  it('T-1.96 returns 413 before 400 for an oversized body that is also invalid', async () => {
    const app = await buildApp(file)

    const response = await request(app).post('/requests').send({ title: OVERSIZED, actor: 'Nobody', extra: true })

    expect(response.status).toBe(413)
  })
})

describe('helmet', () => {
  it('T-1.51 sets X-Content-Type-Options and Content-Security-Policy on a response', async () => {
    const app = await buildApp(file)

    const response = await request(app).get('/health')

    expect(response.headers['x-content-type-options']).toBe('nosniff')
    expect(response.headers['content-security-policy']).toBeTruthy()
  })
})

describe('history errors', () => {
  it('T-1.52 returns 500 internal_error with a generic body when the store throws, and logs the real error', async () => {
    const logger = recordingLogger()
    const app = await buildApp(file, { logger })
    // A folder where the log file should be makes the next append fail with EISDIR.
    await mkdir(file)

    const response = await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' })

    expect(response.status).toBe(500)
    expect(response.body).toEqual({ error: { code: 'internal_error', message: 'Something went wrong.' } })
    expect(response.text).not.toContain(dir)
    expect(response.text).not.toContain('EISDIR')
    expect(response.text).not.toContain('at ')
    // The folder also makes the rollback fail, so the store logs that first, and the handler logs the real error.
    expect(logger.errors).toHaveLength(2)
    expect((logger.errors[0] as { message: string }).message).toBe('Restoring the event log failed. Writes are refused until history restarts.')
    expect(String(logger.errors[1] && (logger.errors[1] as { error: unknown }).error)).toContain('EISDIR')
  })
})
