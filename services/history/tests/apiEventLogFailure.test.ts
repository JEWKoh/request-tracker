import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DISK_ERROR, faultyFiles } from './faultyFiles.js'
import { buildApp, makeTempDir, recordingLogger, removeTempDirs } from './support.js'

let file: string

beforeEach(async () => {
  file = join(await makeTempDir(), 'events.jsonl')
})

afterEach(removeTempDirs)

const GENERIC = { error: { code: 'internal_error', message: 'Something went wrong.' } }

describe('API when the event log cannot be written', () => {
  it('T-4.32 answers a create with 500 internal_error and the generic body, and the next create works', async () => {
    const app = await buildApp(file, { files: faultyFiles({ failFrom: 1, failCount: 1 }) })

    const failed = await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' })

    expect(failed.status).toBe(500)
    expect(failed.body).toEqual(GENERIC)
    expect(JSON.stringify(failed.body)).not.toContain(DISK_ERROR)

    await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)
    const list = await request(app).get('/requests').expect(200)
    expect(list.body.requests).toHaveLength(1)
  })

  it('T-4.49 refuses every write with 500 internal_error after a failed restore, logs the restore failure once, and still serves reads', async () => {
    const logger = recordingLogger()
    const app = await buildApp(file, { logger, files: faultyFiles({ failFrom: 2, truncateFails: true }) })
    const first = (await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body

    await request(app).post('/requests').send({ title: 'Order desks', actor: 'Alice' }).expect(500)
    const errorsAfterTheFailure = logger.errors.length

    const refused = [
      await request(app).post('/requests').send({ title: 'Third', actor: 'Alice' }),
      await request(app).post('/requests').send({ title: 'Fourth', actor: 'Bob' }),
    ]
    const list = await request(app).get('/requests')

    for (const response of refused) {
      expect(response.status).toBe(500)
      expect(response.body).toEqual(GENERIC)
    }
    expect(logger.errors).toHaveLength(errorsAfterTheFailure)
    expect(logger.errors.filter((entry) => JSON.stringify(entry).includes('Restoring the event log failed'))).toHaveLength(1)
    expect(list.status).toBe(200)
    expect(list.body.requests.map((item: { id: string }) => item.id)).toEqual([first.requestId])
  })
})
