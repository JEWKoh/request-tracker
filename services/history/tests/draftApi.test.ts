import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Express } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createdRecord, DRAFT_1, editedRecord } from './draftRecords.js'
import { buildApp, makeTempDir, recordingPublisher, type RecordingPublisher, removeTempDirs, WORKFLOW_TOKEN } from './support.js'

let app: Express
let dir: string
let file: string
let publisher: RecordingPublisher

beforeEach(async () => {
  dir = await makeTempDir()
  file = join(dir, 'events.jsonl')
  publisher = recordingPublisher(file)
  app = await buildApp(file, { publisher })
})

afterEach(removeTempDirs)

const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999'
const OVERSIZED = 'x'.repeat(11 * 1024)
const WORKFLOW_HEADER = `Bearer ${WORKFLOW_TOKEN}`

type Values = { title: string; priority: string; status: string; assignee: string | null }
type Draft = { id: string; requestId: string; branchEventId: string; values: Values; merged: boolean }

// Creates a request as `low` priority, then changes it to `high`. Returns the request id and both event ids.
async function requestWithTwoEvents(target: Express = app, title = 'Fix printer') {
  const createdEvent = (await request(target).post('/requests').send({ title, priority: 'low', actor: 'Alice' }).expect(201)).body
  const updatedEvent = (
    await request(target).patch(`/requests/${createdEvent.requestId}`).send({ actor: 'Bob', changes: { priority: 'high' } }).expect(200)
  ).body
  return { requestId: createdEvent.requestId as string, createdId: createdEvent.id as string, updatedId: updatedEvent.id as string }
}

async function createDraft(requestId: string, eventId: string, target: Express = app): Promise<Draft> {
  return (await request(target).post(`/requests/${requestId}/drafts`).send({ actor: 'Alice', eventId }).expect(201)).body
}

const logText = () => readFile(file, 'utf8')

describe('draft creation and editing', () => {
  it('F-5.1 branches a draft from the creation event: the draft shows low and the live request still shows high', async () => {
    const { requestId, createdId } = await requestWithTwoEvents()

    const draft = await createDraft(requestId, createdId)

    expect(draft.values.priority).toBe('low')
    const live = (await request(app).get('/requests').expect(200)).body.requests[0]
    expect(live.priority).toBe('high')
  })

  it('F-5.2 edits a draft to in_progress: the draft shows it, and the live request and history do not change', async () => {
    const { requestId, createdId } = await requestWithTwoEvents()
    const draft = await createDraft(requestId, createdId)
    const requestsBefore = (await request(app).get('/requests')).body
    const eventsBefore = (await request(app).get(`/requests/${requestId}/events`)).body

    const edited = await request(app).patch(`/drafts/${draft.id}`).send({ actor: 'Bob', changes: { status: 'in_progress' } })

    expect(edited.status).toBe(200)
    expect(edited.body.values.status).toBe('in_progress')
    expect((await request(app).get('/requests')).body).toEqual(requestsBefore)
    expect((await request(app).get(`/requests/${requestId}/events`)).body).toEqual(eventsBefore)
  })
})

describe('createApp with a drafts file', () => {
  async function writeDrafts(...records: unknown[]) {
    await writeFile(join(dir, 'drafts.jsonl'), records.map((r) => JSON.stringify(r) + '\n').join(''))
  }

  it('T-5.7 starts when every draft names a request and a branch event of that request, and loads the draft', async () => {
    const { requestId, createdId } = await requestWithTwoEvents()
    await writeDrafts(createdRecord(DRAFT_1, requestId, createdId), editedRecord(DRAFT_1, { priority: 'high' }))

    const restarted = await buildApp(file)
    const edited = await request(restarted).patch(`/drafts/${DRAFT_1}`).send({ actor: 'Bob', changes: { status: 'done' } })

    expect(edited.status).toBe(200)
    expect(edited.body.values).toEqual({ title: 'Fix printer', priority: 'high', status: 'done', assignee: null })
  })

  it('T-5.7 throws at startup when the request of a draft is not in the event log', async () => {
    const { createdId } = await requestWithTwoEvents()
    await writeDrafts(createdRecord(DRAFT_1, UNKNOWN_ID, createdId))

    await expect(buildApp(file)).rejects.toThrow()
  })

  it('T-5.7 throws at startup when the branch event of a draft is not in the event log', async () => {
    const { requestId } = await requestWithTwoEvents()
    await writeDrafts(createdRecord(DRAFT_1, requestId, UNKNOWN_ID))

    await expect(buildApp(file)).rejects.toThrow()
  })

  it('T-5.7 throws at startup when the branch event of a draft belongs to another request', async () => {
    const first = await requestWithTwoEvents()
    const second = await requestWithTwoEvents(app, 'Order desks')
    await writeDrafts(createdRecord(DRAFT_1, first.requestId, second.createdId))

    await expect(buildApp(file)).rejects.toThrow()
  })

  it('T-5.7 throws at startup when a record belongs to a draft that was never created', async () => {
    await requestWithTwoEvents()
    await writeDrafts(editedRecord(DRAFT_1, { priority: 'high' }))

    await expect(buildApp(file)).rejects.toThrow()
  })
})

describe('POST /requests/:id/drafts', () => {
  it('T-5.8 returns 201 with exactly id, requestId, branchEventId, values and merged false, and the values are those at the branch point', async () => {
    const { requestId, createdId, updatedId } = await requestWithTwoEvents()

    const atCreation = await request(app).post(`/requests/${requestId}/drafts`).send({ actor: 'Alice', eventId: createdId })
    const atUpdate = await request(app).post(`/requests/${requestId}/drafts`).send({ actor: 'Bob', eventId: updatedId })

    expect(atCreation.status).toBe(201)
    expect(atCreation.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      requestId,
      branchEventId: createdId,
      values: { title: 'Fix printer', priority: 'low', status: 'open', assignee: null },
      merged: false,
    })
    expect(atUpdate.status).toBe(201)
    expect(atUpdate.body.values.priority).toBe('high')
    expect(atUpdate.body.id).not.toBe(atCreation.body.id)
  })

  it('T-5.8 accepts any event type as the branch point, including an undone event', async () => {
    const { requestId } = await requestWithTwoEvents()
    const undoEvent = (await request(app).post(`/requests/${requestId}/undo`).send({ actor: 'Alice' }).expect(200)).body

    const draft = await request(app).post(`/requests/${requestId}/drafts`).send({ actor: 'Alice', eventId: undoEvent.id })

    expect(draft.status).toBe(201)
    expect(draft.body.values.priority).toBe('low')
  })

  it('T-5.9 leaves the live request, the events and events.jsonl unchanged, and publishes nothing', async () => {
    const { requestId, createdId } = await requestWithTwoEvents()
    const requestsBefore = (await request(app).get('/requests')).body
    const eventsBefore = (await request(app).get(`/requests/${requestId}/events`)).body
    const logBefore = await logText()
    const publishedBefore = publisher.published.length

    await createDraft(requestId, createdId)

    expect((await request(app).get('/requests')).body).toEqual(requestsBefore)
    expect((await request(app).get(`/requests/${requestId}/events`)).body).toEqual(eventsBefore)
    expect(await logText()).toBe(logBefore)
    expect(publisher.published).toHaveLength(publishedBefore)
  })

  it('T-5.9 writes the draft to drafts.jsonl and the draft survives a restart', async () => {
    const { requestId, createdId } = await requestWithTwoEvents()
    const draft = await createDraft(requestId, createdId)

    const lines = (await readFile(join(dir, 'drafts.jsonl'), 'utf8')).split('\n').filter((l) => l !== '')
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0] as string)).toMatchObject({ kind: 'created', draftId: draft.id, requestId, branchEventId: createdId })

    const restarted = await buildApp(file)
    const edited = await request(restarted).patch(`/drafts/${draft.id}`).send({ actor: 'Bob', changes: { status: 'done' } })
    expect(edited.status).toBe(200)
    expect(edited.body).toEqual({ ...draft, values: { ...draft.values, status: 'done' } })
  })

  it.each([
    ['a request id that is not a UUID', 400, 'not-a-uuid', 'event'],
    ['an event id that is not a UUID', 400, 'request', 'not-a-uuid'],
    ['an unknown request', 404, UNKNOWN_ID, 'event'],
    ['an unknown event', 404, 'request', UNKNOWN_ID],
    ['an event of another request', 404, 'request', 'other'],
  ])('T-5.10 answers %s with %i', async (_name, status, requestPart, eventPart) => {
    const first = await requestWithTwoEvents()
    const second = await requestWithTwoEvents(app, 'Order desks')
    const requestId = requestPart === 'request' ? first.requestId : requestPart
    const eventId = eventPart === 'event' ? first.createdId : eventPart === 'other' ? second.createdId : eventPart

    const response = await request(app).post(`/requests/${requestId}/drafts`).send({ actor: 'Alice', eventId })

    expect(response.status).toBe(status)
    expect(response.body.error.code).toBe(status === 400 ? 'invalid_request' : 'not_found')
  })

  it.each([
    ['an unknown field', (id: string) => ({ actor: 'Alice', eventId: id, extra: 1 })],
    ['a wrong type', (_id: string) => ({ actor: 'Alice', eventId: 5 })],
    ['no eventId', (_id: string) => ({ actor: 'Alice' })],
    ['no actor', (id: string) => ({ eventId: id })],
    ['the actor workflow', (id: string) => ({ actor: 'workflow', eventId: id })],
    ['another actor name', (id: string) => ({ actor: 'Carol', eventId: id })],
  ])('T-5.11 answers %s with 400 invalid_request and creates nothing', async (_name, body) => {
    const { requestId, createdId } = await requestWithTwoEvents()

    const response = await request(app).post(`/requests/${requestId}/drafts`).send(body(createdId))

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
    await expect(readFile(join(dir, 'drafts.jsonl'), 'utf8')).rejects.toThrow()
  })
})

describe('PATCH /drafts/:draftId', () => {
  let draft: Draft
  let requestId: string

  beforeEach(async () => {
    const ids = await requestWithTwoEvents()
    requestId = ids.requestId
    draft = await createDraft(ids.requestId, ids.createdId)
  })

  const edit = (changes: unknown, extra: Record<string, unknown> = {}) =>
    request(app).patch(`/drafts/${draft.id}`).send({ actor: 'Bob', changes, ...extra })

  it('T-5.12 returns 200 with the Draft and trimmed values for changes with spaces around title and assignee', async () => {
    const response = await edit({ title: '  New title  ', assignee: '  Dana  ' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ ...draft, values: { ...draft.values, title: 'New title', assignee: 'Dana' } })
  })

  it('T-5.12 accepts every field at once, a 200 character title, a 50 character assignee and assignee null', async () => {
    expect((await edit({ title: 'a'.repeat(200) })).status).toBe(200)
    expect((await edit({ assignee: 'b'.repeat(50) })).status).toBe(200)
    const all = await edit({ title: 'Final', priority: 'normal', status: 'done', assignee: null })

    expect(all.status).toBe(200)
    expect(all.body.values).toEqual({ title: 'Final', priority: 'normal', status: 'done', assignee: null })
  })

  it.each([
    ['a 201 character title', { title: 'a'.repeat(201) }],
    ['a 51 character assignee', { assignee: 'b'.repeat(51) }],
    ['a title of spaces', { title: '   ' }],
    ['an empty assignee', { assignee: '' }],
    ['a priority that is not allowed', { priority: 'urgent' }],
  ])('T-5.12 answers %s with 400 invalid_request', async (_name, changes) => {
    const response = await edit(changes)

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it.each([
    ['changes equal to the draft', { actor: 'Bob', changes: { title: 'Fix printer', priority: 'low' } }],
    ['changes equal to the draft after trimming', { actor: 'Bob', changes: { title: '  Fix printer  ' } }],
    ['empty changes', { actor: 'Bob', changes: {} }],
    ['an unknown field in the body', { actor: 'Bob', changes: { status: 'done' }, extra: 1 }],
    ['an unknown field in changes', { actor: 'Bob', changes: { color: 'red' } }],
    ['the actor workflow', { actor: 'workflow', changes: { status: 'done' } }],
  ])('T-5.13 answers %s with 400 invalid_request', async (_name, body) => {
    const response = await request(app).patch(`/drafts/${draft.id}`).send(body)

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it('T-5.13 answers an id that is not a UUID with 400 and an unknown draft with 404', async () => {
    const notUuid = await request(app).patch('/drafts/not-a-uuid').send({ actor: 'Bob', changes: { status: 'done' } })
    const unknown = await request(app).patch(`/drafts/${UNKNOWN_ID}`).send({ actor: 'Bob', changes: { status: 'done' } })

    expect(notUuid.status).toBe(400)
    expect(notUuid.body.error.code).toBe('invalid_request')
    expect(unknown.status).toBe(404)
    expect(unknown.body.error.code).toBe('not_found')
  })

  it('T-5.14 leaves the live request and the event log unchanged and publishes nothing', async () => {
    const requestsBefore = (await request(app).get('/requests')).body
    const eventsBefore = (await request(app).get(`/requests/${requestId}/events`)).body
    const logBefore = await logText()
    const publishedBefore = publisher.published.length

    await edit({ status: 'done', assignee: 'Dana' }).expect(200)

    expect((await request(app).get('/requests')).body).toEqual(requestsBefore)
    expect((await request(app).get(`/requests/${requestId}/events`)).body).toEqual(eventsBefore)
    expect(await logText()).toBe(logBefore)
    expect(publisher.published).toHaveLength(publishedBefore)
  })

  it('T-5.14 appends an edited record to drafts.jsonl', async () => {
    await edit({ status: 'done' }).expect(200)

    const lines = (await readFile(join(dir, 'drafts.jsonl'), 'utf8')).split('\n').filter((l) => l !== '')
    expect(lines.map((l) => JSON.parse(l).kind)).toEqual(['created', 'edited'])
    expect(JSON.parse(lines[1] as string)).toMatchObject({ draftId: draft.id, changes: { status: 'done' }, actor: 'Bob' })
  })
})

describe('create and edit: zero trust', () => {
  async function ids() {
    const { requestId, createdId } = await requestWithTwoEvents()
    const draft = await createDraft(requestId, createdId)
    return { requestId, createdId, draftId: draft.id }
  }

  it('T-5.15 answers a body over 10 KB with 413 payload_too_large on create and on edit', async () => {
    const { requestId, createdId, draftId } = await ids()

    const create = await request(app).post(`/requests/${requestId}/drafts`).send({ actor: 'Alice', eventId: createdId, pad: OVERSIZED })
    const patch = await request(app).patch(`/drafts/${draftId}`).send({ actor: 'Bob', changes: { title: OVERSIZED } })

    for (const response of [create, patch]) {
      expect(response.status).toBe(413)
      expect(response.body.error.code).toBe('payload_too_large')
    }
  })

  it('T-5.16 answers 429 rate_limited after the limit, and counts a draft create and a draft edit with the other writes', async () => {
    const limited = await buildApp(join(await makeTempDir(), 'events.jsonl'), { rateLimit: { limit: 3, windowMs: 60_000 } })
    const createdEvent = (await request(limited).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body
    const draft = await createDraft(createdEvent.requestId, createdEvent.id, limited)
    await request(limited).patch(`/drafts/${draft.id}`).send({ actor: 'Bob', changes: { status: 'done' } }).expect(200)

    const fourth = await request(limited).post(`/requests/${createdEvent.requestId}/drafts`).send({ actor: 'Alice', eventId: createdEvent.id })

    expect(fourth.status).toBe(429)
    expect(fourth.body.error.code).toBe('rate_limited')
  })

  it.each([
    ['a wrong token', 'Bearer wrong-token'],
    ['the token of another service', `Bearer ${'f'.repeat(64)}`],
    ['another scheme', 'Basic dXNlcjpwYXNz'],
    ['an empty token', 'Bearer '],
  ])('T-5.17 answers %s with 401 unauthorized, not 400, and does not read a malformed body', async (_name, header) => {
    const { requestId, draftId } = await ids()
    const logBefore = await logText()

    const create = await request(app)
      .post(`/requests/${requestId}/drafts`)
      .set('Authorization', header)
      .set('Content-Type', 'application/json')
      .send('{bad json')
    const patch = await request(app).patch(`/drafts/${draftId}`).set('Authorization', header).set('Content-Type', 'application/json').send('{bad json')

    for (const response of [create, patch]) {
      expect(response.status).toBe(401)
      expect(response.body.error.code).toBe('unauthorized')
    }
    expect(await logText()).toBe(logBefore)
  })

  it('T-5.17 answers 401 before 413 for an oversized body with a wrong token', async () => {
    const { requestId, createdId } = await ids()

    const response = await request(app)
      .post(`/requests/${requestId}/drafts`)
      .set('Authorization', 'Bearer wrong-token')
      .send({ actor: 'Alice', eventId: createdId, pad: OVERSIZED })

    expect(response.status).toBe(401)
  })

  it('T-5.17 creates no draft for a wrong token', async () => {
    const { requestId, createdId } = await requestWithTwoEvents()

    await request(app).post(`/requests/${requestId}/drafts`).set('Authorization', 'Bearer wrong-token').send({ actor: 'Alice', eventId: createdId }).expect(401)

    await expect(readFile(join(dir, 'drafts.jsonl'), 'utf8')).rejects.toThrow()
  })

  it('T-5.18 answers the workflow token with 403 forbidden on create and on edit, also with an invalid body', async () => {
    const { requestId, createdId, draftId } = await ids()
    const draftsBefore = await readFile(join(dir, 'drafts.jsonl'), 'utf8')

    const responses = await Promise.all([
      request(app).post(`/requests/${requestId}/drafts`).set('Authorization', WORKFLOW_HEADER).send({ actor: 'Alice', eventId: createdId }),
      request(app).post(`/requests/${requestId}/drafts`).set('Authorization', WORKFLOW_HEADER).send({ nonsense: true }),
      request(app).patch(`/drafts/${draftId}`).set('Authorization', WORKFLOW_HEADER).send({ changes: { status: 'done' } }),
      request(app).patch(`/drafts/${draftId}`).set('Authorization', WORKFLOW_HEADER).send({ nonsense: true }),
      request(app).patch(`/drafts/${UNKNOWN_ID}`).set('Authorization', WORKFLOW_HEADER).send({ nonsense: true }),
    ])

    for (const response of responses) {
      expect(response.status).toBe(403)
      expect(response.body.error.code).toBe('forbidden')
    }
    expect(await readFile(join(dir, 'drafts.jsonl'), 'utf8')).toBe(draftsBefore)
  })

  it('T-5.18 answers the workflow token with 403 on edit before the body is parsed, for a malformed body and for an oversized body', async () => {
    const { draftId } = await ids()
    const draftsBefore = await readFile(join(dir, 'drafts.jsonl'), 'utf8')

    const malformed = await request(app)
      .patch(`/drafts/${draftId}`)
      .set('Authorization', WORKFLOW_HEADER)
      .set('Content-Type', 'application/json')
      .send('{bad json')
    const oversized = await request(app)
      .patch(`/drafts/${draftId}`)
      .set('Authorization', WORKFLOW_HEADER)
      .send({ actor: 'Bob', changes: { title: OVERSIZED } })

    for (const response of [malformed, oversized]) {
      expect(response.status).toBe(403)
      expect(response.body.error.code).toBe('forbidden')
    }
    expect(await readFile(join(dir, 'drafts.jsonl'), 'utf8')).toBe(draftsBefore)
  })

  it('T-5.18 still answers a malformed body on edit with 400, and an oversized one with 413, for a caller with no header', async () => {
    const { draftId } = await ids()

    const malformed = await request(app).patch(`/drafts/${draftId}`).set('Content-Type', 'application/json').send('{bad json')
    const oversized = await request(app).patch(`/drafts/${draftId}`).send({ actor: 'Bob', changes: { title: OVERSIZED } })

    expect(malformed.status).toBe(400)
    expect(oversized.status).toBe(413)
  })

  it('T-5.19 answers 400 before 404 when the body is invalid and the request is unknown', async () => {
    const response = await request(app).post(`/requests/${UNKNOWN_ID}/drafts`).send({ actor: 'workflow' })

    expect(response.status).toBe(400)
  })

  it('T-5.19 answers 413 before 400 when the body is oversized and its content is invalid', async () => {
    const { requestId } = await ids()

    const response = await request(app).post(`/requests/${requestId}/drafts`).send({ actor: 'workflow', pad: OVERSIZED })

    expect(response.status).toBe(413)
  })

  it('T-5.19 answers 401 before 400 when there is a wrong header and an invalid body', async () => {
    const { requestId } = await ids()

    const response = await request(app).post(`/requests/${requestId}/drafts`).set('Authorization', 'Bearer wrong-token').send({ actor: 'workflow' })

    expect(response.status).toBe(401)
  })

  it('T-5.19 answers 429 before 401 when over the limit with a wrong header', async () => {
    const limited = await buildApp(join(await makeTempDir(), 'events.jsonl'), { rateLimit: { limit: 1, windowMs: 60_000 } })
    const createdEvent = (await request(limited).post('/requests').send({ title: 'Fix printer', actor: 'Alice' }).expect(201)).body

    const response = await request(limited)
      .post(`/requests/${createdEvent.requestId}/drafts`)
      .set('Authorization', 'Bearer wrong-token')
      .send({ actor: 'Alice', eventId: createdEvent.id })

    expect(response.status).toBe(429)
  })
})
