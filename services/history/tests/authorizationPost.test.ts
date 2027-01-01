import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp, makeTempDir, removeTempDirs, WORKFLOW_TOKEN } from './support.js'

let file: string

beforeEach(async () => {
  file = join(await makeTempDir(), 'events.jsonl')
})

afterEach(removeTempDirs)

const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999'
const OVERSIZED = 'x'.repeat(11 * 1024)
const UNAUTHORIZED = { error: { code: 'unauthorized', message: 'Unauthorized.' } }
const FORBIDDEN = { error: { code: 'forbidden', message: 'Not permitted.' } }

// A wrong bearer token, a value that is not a bearer token, and an empty header.
const HEADERS = [['a wrong bearer token', 'Bearer wrong'], ['a value that is not a bearer token', 'Basic dXNlcjpwYXNz'], ['an empty value', '']]

type Send = (path: string, header: string, body: unknown) => request.Test

function post(app: Parameters<typeof request>[0]): Send {
  return (path, header, body) => request(app).post(path).set('Authorization', header).send(body as object)
}

describe('POST /requests with an Authorization header', () => {
  it.each(HEADERS)('T-6.11 returns 401 for %s, whatever the body', async (_name, header) => {
    const send = post(await buildApp(file))
    const valid = { title: 'Fix printer', actor: 'Alice' }

    const responses = [
      await send('/requests', header, valid),
      await send('/requests', header, { title: '', actor: 'Nobody' }),
      await send('/requests', header, { title: OVERSIZED, actor: 'Alice' }),
      await request(await buildApp(join(await makeTempDir(), 'events.jsonl')))
        .post('/requests')
        .set('Authorization', header)
        .set('Content-Type', 'application/json')
        .send('{not json'),
    ]

    for (const response of responses) {
      expect(response.status).toBe(401)
      expect(response.body).toEqual(UNAUTHORIZED)
    }
    await expect(readFile(file, 'utf8')).resolves.toBe('')
  })

  it.each(HEADERS)('T-6.12 returns 401 on undo for %s, for a known and an unknown id', async (_name, header) => {
    const app = await buildApp(file)
    const send = post(app)
    const created = (await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body

    for (const id of [created.requestId, UNKNOWN_ID]) {
      const response = await send(`/requests/${id}/undo`, header, { actor: 'Alice' })
      expect(response.status).toBe(401)
      expect(response.body).toEqual(UNAUTHORIZED)
    }
    expect((await readFile(file, 'utf8')).trimEnd().split('\n')).toHaveLength(1)
  })

  it.each([
    ['/requests', { title: 'One', actor: 'Alice' }],
    [`/requests/${UNKNOWN_ID}/undo`, { actor: 'Alice' }],
  ])('T-6.13 answers 429 first, then 401 before 413 and 400, on %s', async (path, valid) => {
    const app = await buildApp(file, { rateLimit: { limit: 3, windowMs: 60_000 } })
    const send = post(app)
    await request(app).post('/requests').send({ title: 'One', actor: 'Alice' }).expect(201)

    const oversized = await send(path, 'Bearer wrong', { ...valid, title: OVERSIZED })
    const invalid = await send(path, 'Bearer wrong', { nonsense: true })
    const limited = await send(path, 'Bearer wrong', valid)

    expect(oversized.status).toBe(401)
    expect(invalid.status).toBe(401)
    expect(limited.status).toBe(429)
  })

  it.each([
    ['/requests', { title: 'One', actor: 'Alice' }],
    [`/requests/${UNKNOWN_ID}/undo`, { actor: 'Alice' }],
  ])('T-6.14 returns 403 for the workflow token on %s, with a valid and a malformed body', async (path, valid) => {
    const app = await buildApp(file)
    const auth = `Bearer ${WORKFLOW_TOKEN}`

    const responses = [
      await request(app).post(path).set('Authorization', auth).send(valid),
      await request(app).post(path).set('Authorization', auth).set('Content-Type', 'application/json').send('{not json'),
    ]

    for (const response of responses) {
      expect(response.status).toBe(403)
      expect(response.body).toEqual(FORBIDDEN)
    }
  })

  it('T-6.15 still creates and undoes with no header, and answers GET as before', async () => {
    const app = await buildApp(file)

    const created = await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' })
    await request(app).patch(`/requests/${created.body.requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } }).expect(200)
    const undone = await request(app).post(`/requests/${created.body.requestId}/undo`).send({ actor: 'Alice' })

    expect(created.status).toBe(201)
    expect(undone.status).toBe(200)
    expect((await request(app).get('/requests')).status).toBe(200)
    expect((await request(app).get('/health')).status).toBe(200)
    expect((await request(app).get('/requests').set('Authorization', 'Bearer wrong')).status).toBe(200)
    expect((await request(app).get(`/requests/${created.body.requestId}/events`).set('Authorization', 'Bearer wrong')).status).toBe(200)
  })
})
