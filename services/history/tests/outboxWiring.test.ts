import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Event } from '../src/domain/types.js'
import type { DeliveryResult, WorkflowDelivery } from '../src/services/WorkflowDelivery.js'
import { created, REQUEST_A, REQUEST_B, updated } from './events.js'
import { buildApp, counterIds, makeTempDir, recordingDelivery, removeTempDirs } from './support.js'

let dir: string
let file: string
let deliveredFile: string

beforeEach(async () => {
  dir = await makeTempDir()
  file = join(dir, 'events.jsonl')
  deliveredFile = join(dir, 'delivered.jsonl')
})

afterEach(removeTempDirs)

// Timers that never fire, so a failed delivery is not retried during the test.
const stoppedTimers = { setTimeout: () => undefined }

const neverSettles: WorkflowDelivery = { deliver: () => new Promise<DeliveryResult>(() => undefined) }

const line = (event: Event) => `${JSON.stringify(event)}\n`

describe('history hands request.created events to the outbox', () => {
  it('T-3.86 delivers the created event only, once, for a create, an update and an undo', async () => {
    const delivery = recordingDelivery()
    const app = await buildApp(file, { delivery, deliveredFile })

    const createdEvent = (await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body
    await request(app).patch(`/requests/${createdEvent.requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } }).expect(200)
    await request(app).post(`/requests/${createdEvent.requestId}/undo`).send({ actor: 'Alice' }).expect(200)

    await vi.waitFor(() => expect(delivery.delivered).toEqual([createdEvent]))
  })

  it.each([
    ['never resolves', neverSettles],
    ['is not accepted', recordingDelivery(false)],
  ])('T-3.87 returns 201 with the same body when the delivery %s, and later writes still succeed', async (_name, delivery) => {
    const working = await buildApp(join(await makeTempDir(), 'events.jsonl'), { newId: counterIds() })
    const app = await buildApp(file, { delivery, deliveredFile, timers: stoppedTimers, newId: counterIds() })

    const expected = await request(working).post('/requests').send({ title: 'Fix printer', priority: 'high', actor: 'Alice' })
    const response = await request(app).post('/requests').send({ title: 'Fix printer', priority: 'high', actor: 'Alice' })
    const edit = await request(app).patch(`/requests/${response.body.requestId}`).send({ actor: 'Bob', changes: { status: 'done' } })
    const undo = await request(app).post(`/requests/${response.body.requestId}/undo`).send({ actor: 'Bob' })

    expect(response.status).toBe(201)
    expect(response.body).toEqual(expected.body)
    expect(edit.status).toBe(200)
    expect(undo.status).toBe(200)
  })

  it('T-3.88 delivers an event after a restart when it was not delivered before', async () => {
    const before = await buildApp(file, { delivery: recordingDelivery(false), deliveredFile, timers: stoppedTimers })
    const createdEvent = (await request(before).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body

    const delivery = recordingDelivery()
    await buildApp(file, { delivery, deliveredFile })

    await vi.waitFor(() => expect(delivery.delivered).toEqual([createdEvent]))
  })

  it('T-3.88 does not deliver an event again after a restart once it was delivered', async () => {
    const first = recordingDelivery()
    const before = await buildApp(file, { delivery: first, deliveredFile })
    await request(before).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)
    await vi.waitFor(() => expect(first.delivered).toHaveLength(1))
    await vi.waitFor(async () => expect(await readFile(deliveredFile, 'utf8')).toContain('eventId'))

    const after = recordingDelivery()
    const restarted = await buildApp(file, { delivery: after, deliveredFile })
    await request(restarted).get('/health').expect(200)

    expect(after.delivered).toEqual([])
  })

  it('T-3.89 delivers a request.created event that is in the event log but not in the delivered log', async () => {
    const event = created(1, REQUEST_A, 'Fix printer')
    await writeFile(file, line(event))
    const delivery = recordingDelivery()

    await buildApp(file, { delivery, deliveredFile })

    await vi.waitFor(() => expect(delivery.delivered).toEqual([event]))
  })

  it('T-3.91 delivers every request.created event of a Part 2 event log on the first Part 3 start', async () => {
    const events = [
      created(1, REQUEST_A, 'Fix printer'),
      updated(2, REQUEST_A, { priority: 'high' }),
      created(3, REQUEST_B, 'Order desks'),
      updated(4, REQUEST_B, { status: 'done' }),
    ]
    await writeFile(file, events.map(line).join(''))
    const delivery = recordingDelivery()

    await buildApp(file, { delivery, deliveredFile })

    await vi.waitFor(() => expect(delivery.delivered).toEqual([events[0], events[2]]))
  })

  it('T-6.8 answers 201 and keeps the event in the log when the outbox parks it', async () => {
    const attempts: number[] = []
    const rejecting: WorkflowDelivery = {
      deliver: async (event) => {
        attempts.push(event.seq)
        return { ok: false, reason: 'status 422', rejected: true }
      },
    }
    // Fires a retry at once, but stops at 30 attempts so a missing limit ends the test and does not loop.
    const immediate = { setTimeout: (callback: () => void) => void (attempts.length < 30 && queueMicrotask(callback)) }
    const app = await buildApp(file, { delivery: rejecting, deliveredFile, timers: immediate })

    const first = await request(app).post('/requests').send({ title: 'Fix printer', actor: 'Alice' })
    await vi.waitFor(() => expect(attempts).toEqual([1, 1, 1, 1, 1]))
    const second = await request(app).post('/requests').send({ title: 'Order desks', actor: 'Alice' })
    await vi.waitFor(() => expect(attempts).toHaveLength(10))

    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    const stored = (await readFile(file, 'utf8')).trim().split('\n').map((text) => JSON.parse(text).seq)
    expect(stored).toEqual([1, 2])
    expect(await readFile(deliveredFile, 'utf8').catch(() => '')).toBe('')
  })
})
