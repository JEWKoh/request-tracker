import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp, makeTempDir, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

describe('history persistence', () => {
  it('T-1.20 returns identical requests and events after a restart', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const first = await buildApp(file)
    const createdEvent = (await request(first).post('/requests').send({ title: 'Fix printer', actor: 'Alice' })).body
    await request(first)
      .patch(`/requests/${createdEvent.requestId}`)
      .send({ actor: 'Bob', changes: { priority: 'high', assignee: 'Dana' } })
      .expect(200)
    const requestsBefore = (await request(first).get('/requests')).body
    const eventsBefore = (await request(first).get(`/requests/${createdEvent.requestId}/events`)).body

    const restarted = await buildApp(file)
    const requestsAfter = (await request(restarted).get('/requests')).body
    const eventsAfter = (await request(restarted).get(`/requests/${createdEvent.requestId}/events`)).body

    expect(requestsBefore.requests).toHaveLength(1)
    expect(eventsBefore).toHaveLength(2)
    expect(requestsAfter).toEqual(requestsBefore)
    expect(eventsAfter).toEqual(eventsBefore)
  })

  it('T-1.21 gives 10 parallel creates the seq values 1 to 10 and writes 10 lines', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const app = await buildApp(file)

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) => request(app).post('/requests').send({ title: `Request ${i}`, actor: 'Alice' })),
    )

    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(201))
    expect(responses.map((r) => r.body.seq).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    const lines = (await readFile(file, 'utf8')).split('\n').filter((l) => l !== '')
    expect(lines).toHaveLength(10)
  })

  it('T-1.22 leaves the file unchanged when a POST is invalid', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const app = await buildApp(file)
    await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)
    const before = await readFile(file, 'utf8')

    const response = await request(app).post('/requests').send({ title: '', actor: 'Alice' })

    expect(response.status).toBe(400)
    expect(await readFile(file, 'utf8')).toBe(before)
  })
})
