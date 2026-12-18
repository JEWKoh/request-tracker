import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HttpEventPublisher } from '../src/services/HttpEventPublisher.js'
import { buildApp, makeTempDir, recordingLogger, recordingPublisher, removeTempDirs } from './support.js'

let file: string

beforeEach(async () => {
  file = join(await makeTempDir(), 'events.jsonl')
})

afterEach(removeTempDirs)

const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999'

describe('history publishes persisted events', () => {
  it('T-2.32 publishes the event of each create, update and undo once, in seq order', async () => {
    const publisher = recordingPublisher()
    const app = await buildApp(file, { publisher })

    const created = (await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body
    const updated = (await request(app).patch(`/requests/${created.requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } }).expect(200)).body
    const undone = (await request(app).post(`/requests/${created.requestId}/undo`).send({ actor: 'Alice' }).expect(200)).body

    expect(publisher.published).toEqual([created, updated, undone])
    expect(publisher.published.map((event) => event.seq)).toEqual([1, 2, 3])
  })

  it('T-2.32 publishes in seq order for writes sent at the same time', async () => {
    const publisher = recordingPublisher()
    const app = await buildApp(file, { publisher })

    await Promise.all(
      ['A', 'B', 'C', 'D'].map((title) => request(app).post('/requests').send({ title, actor: 'Alice' }).expect(201)),
    )

    expect(publisher.published.map((event) => event.seq)).toEqual([1, 2, 3, 4])
  })

  it('T-2.33 has already written the event to the log file when publish is called', async () => {
    const publisher = recordingPublisher(file)
    const app = await buildApp(file, { publisher })

    const created = (await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body
    await request(app).patch(`/requests/${created.requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } }).expect(200)

    const [afterCreate, afterUpdate] = publisher.logAtPublish
    expect(afterCreate?.trimEnd().split('\n').map((line) => JSON.parse(line).seq)).toEqual([1])
    expect(afterUpdate?.trimEnd().split('\n').map((line) => JSON.parse(line).seq)).toEqual([1, 2])
  })

  it('T-2.34 publishes nothing for a 400, a 404 and a 409', async () => {
    const publisher = recordingPublisher()
    const app = await buildApp(file, { publisher })
    const created = (await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body
    publisher.published.length = 0

    await request(app).post('/requests').send({ title: '', actor: 'Alice' }).expect(400)
    await request(app).patch(`/requests/${created.requestId}`).send({ actor: 'Bob', changes: { priority: 'normal' } }).expect(400)
    await request(app).patch(`/requests/${UNKNOWN_ID}`).send({ actor: 'Bob', changes: { priority: 'high' } }).expect(404)
    await request(app).post(`/requests/${UNKNOWN_ID}/undo`).send({ actor: 'Bob' }).expect(404)
    await request(app).post(`/requests/${created.requestId}/undo`).send({ actor: 'Bob' }).expect(409)

    expect(publisher.published).toEqual([])
  })

  it('T-2.34 publishes nothing when the append fails', async () => {
    const publisher = recordingPublisher()
    const app = await buildApp(file, { publisher })
    // The log file does not exist until the first append. A folder in its place makes that append fail.
    await mkdir(file)

    await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(500)

    expect(publisher.published).toEqual([])
  })
})

describe('history saves when realtime is not working', () => {
  function neverSettles(): typeof fetch {
    return (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      })
  }

  it('T-2.39 returns 201 for a create while fetch never settles', async () => {
    const publisher = new HttpEventPublisher('http://127.0.0.1:3002', 'a-token', neverSettles(), recordingLogger(), 60_000)
    const app = await buildApp(file, { publisher })

    const response = await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' })

    expect(response.status).toBe(201)
  })

  it('T-2.40 returns 201 when fetch rejects, and the next write also succeeds with both events logged', async () => {
    const logger = recordingLogger()
    const failing: typeof fetch = () => Promise.reject(new TypeError('fetch failed'))
    const publisher = new HttpEventPublisher('http://127.0.0.1:3002', 'a-token', failing, logger)
    const app = await buildApp(file, { publisher })

    await request(app).post('/requests').send({ title: 'First', actor: 'Alice' }).expect(201)
    await request(app).post('/requests').send({ title: 'Second', actor: 'Alice' }).expect(201)

    const lines = (await readFile(file, 'utf8')).trimEnd().split('\n')
    expect(lines.map((line) => JSON.parse(line).seq)).toEqual([1, 2])
    await expect.poll(() => logger.warnings.length).toBe(2)
  })
})
