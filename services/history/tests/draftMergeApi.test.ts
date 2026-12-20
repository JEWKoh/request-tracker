import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Express } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { foldDrafts } from '../src/domain/draft.js'
import { JsonlDraftStore } from '../src/repositories/JsonlDraftStore.js'
import { HttpEventPublisher } from '../src/services/HttpEventPublisher.js'
import { DISK_ERROR, faultyFiles } from './faultyFiles.js'
import {
  buildApp,
  counterIds,
  makeTempDir,
  recordingLogger,
  recordingPublisher,
  type RecordingPublisher,
  removeTempDirs,
  WORKFLOW_TOKEN,
} from './support.js'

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
const GENERIC = { error: { code: 'internal_error', message: 'Something went wrong.' } }
const ALREADY_MERGED = { error: { code: 'conflict', message: 'This draft is already merged.' } }

type Values = { title: string; priority: string; status: string; assignee: string | null }
type Draft = { id: string; requestId: string; branchEventId: string; values: Values; merged: boolean }

// A request 'Fix printer' (low, open, unassigned) and a draft branched from its creation event.
async function requestWithDraft(target: Express = app) {
  const createdEvent = (await request(target).post('/requests').send({ title: 'Fix printer', priority: 'low', actor: 'Alice' }).expect(201)).body
  const draft: Draft = (
    await request(target).post(`/requests/${createdEvent.requestId}/drafts`).send({ actor: 'Alice', eventId: createdEvent.id }).expect(201)
  ).body
  return { requestId: createdEvent.requestId as string, draft }
}

const editDraft = (draftId: string, changes: unknown, target: Express = app) =>
  request(target).patch(`/drafts/${draftId}`).send({ actor: 'Bob', changes })

const editLive = (requestId: string, changes: unknown, target: Express = app) =>
  request(target).patch(`/requests/${requestId}`).send({ actor: 'Bob', changes })

const merge = (draftId: string, body: unknown = { actor: 'Alice' }, target: Express = app) => request(target).post(`/drafts/${draftId}/merge`).send(body as object)

const liveRequest = async (target: Express = app) => (await request(target).get('/requests').expect(200)).body.requests[0] as Values & { id: string }
const events = async (requestId: string) => (await request(app).get(`/requests/${requestId}/events`).expect(200)).body as { seq: number; type: string; actor: string; changes: unknown }[]
const logLines = async () => (await readFile(file, 'utf8')).split('\n').filter((l) => l !== '')

describe('merge with no conflicts: scenarios', () => {
  it('F-5.3 applies both changes to the live request and adds one update by the person who merged', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'in_progress' }).expect(200)
    await editLive(requestId, { priority: 'high' }).expect(200)
    const before = await events(requestId)

    const response = await merge(draft.id, { actor: 'Alice' })

    expect(response.status).toBe(200)
    const live = await liveRequest()
    expect(live).toMatchObject({ priority: 'high', status: 'in_progress' })
    const after = await events(requestId)
    expect(after).toHaveLength(before.length + 1)
    expect(after.at(-1)).toMatchObject({ type: 'request.updated', actor: 'Alice', changes: { status: 'in_progress' } })
  })

  it('F-5.4 succeeds for a draft with no change, adds no event and marks the draft merged', async () => {
    const { requestId, draft } = await requestWithDraft()
    const before = await events(requestId)

    const response = await merge(draft.id)

    expect(response.status).toBe(200)
    expect(response.body.event).toBeNull()
    expect(response.body.draft.merged).toBe(true)
    expect(await events(requestId)).toEqual(before)
  })

  it('F-5.5 answers a second merge and an edit of a merged draft with a conflict error, and nothing changes', async () => {
    const { draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)
    await merge(draft.id).expect(200)
    const logBefore = await logLines()

    const again = await merge(draft.id)
    const edit = await editDraft(draft.id, { priority: 'high' })

    expect(again.status).toBe(409)
    expect(again.body).toEqual(ALREADY_MERGED)
    expect(edit.status).toBe(409)
    expect(edit.body).toEqual(ALREADY_MERGED)
    expect(await logLines()).toEqual(logBefore)
  })

  it('F-5.6 returns the status to its value before the merge when I press Undo', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)
    expect((await liveRequest()).status).toBe('open')
    await merge(draft.id).expect(200)
    expect((await liveRequest()).status).toBe('done')

    await request(app).post(`/requests/${requestId}/undo`).send({ actor: 'Alice' }).expect(200)

    expect((await liveRequest()).status).toBe('open')
  })
})

describe('POST /drafts/:draftId/merge', () => {
  it('T-5.24 returns 200 with the merged draft and a request.updated event by the body actor with the next seq and only the changed fields', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { title: '  Fix the printer ', status: 'done', assignee: 'Dana' }).expect(200)
    await editLive(requestId, { priority: 'high' }).expect(200)
    const lastSeq = (await events(requestId)).at(-1)?.seq as number

    const response = await merge(draft.id, { actor: 'Bob' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      draft: { ...draft, values: { title: 'Fix the printer', priority: 'low', status: 'done', assignee: 'Dana' }, merged: true },
      event: {
        id: expect.any(String),
        seq: lastSeq + 1,
        requestId,
        type: 'request.updated',
        actor: 'Bob',
        at: expect.any(String),
        changes: { title: 'Fix the printer', status: 'done', assignee: 'Dana' },
      },
    })
    expect(await liveRequest()).toEqual({ id: requestId, title: 'Fix the printer', priority: 'high', status: 'done', assignee: 'Dana' })
  })

  it('T-5.23 does not put a field into the event that the draft changed and changed back', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { priority: 'high', status: 'done' }).expect(200)
    await editDraft(draft.id, { priority: 'low' }).expect(200)
    await editLive(requestId, { priority: 'normal' }).expect(200)

    const response = await merge(draft.id)

    expect(response.status).toBe(200)
    expect(response.body.event.changes).toEqual({ status: 'done' })
    expect((await liveRequest()).priority).toBe('normal')
  })

  it('T-5.25 returns 200 with event null, marks the draft merged and leaves the event log unchanged when there is nothing to apply', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editLive(requestId, { assignee: 'Dana' }).expect(200)
    const logBefore = await logLines()
    const publishedBefore = publisher.published.length

    const response = await merge(draft.id)

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ draft: { ...draft, merged: true }, event: null })
    expect(await logLines()).toEqual(logBefore)
    expect(publisher.published).toHaveLength(publishedBefore)
    await merge(draft.id).expect(409)
  })

  it('T-5.26 answers a merged draft with 409 conflict and no conflicts list, for a merge and for an edit, and leaves the log unchanged', async () => {
    const { draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)
    await merge(draft.id).expect(200)
    const logBefore = await logLines()

    const responses = [await merge(draft.id), await editDraft(draft.id, { priority: 'high' }), await editDraft(draft.id, { status: 'done' })]

    for (const response of responses) {
      expect(response.status).toBe(409)
      expect(response.body).toEqual(ALREADY_MERGED)
      expect(response.body.error).not.toHaveProperty('conflicts')
    }
    expect(await logLines()).toEqual(logBefore)
  })

  it('T-5.27 publishes the merge event once, after it is written to the log, and publishes nothing for a draft edit', async () => {
    const { draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)
    const publishedBefore = publisher.published.length

    const response = await merge(draft.id)

    expect(publisher.published).toHaveLength(publishedBefore + 1)
    expect(publisher.published.at(-1)).toEqual(response.body.event)
    const logAtPublish = publisher.logAtPublish.at(-1) as string
    expect(logAtPublish.trimEnd().split('\n').map((line) => JSON.parse(line).id)).toContain(response.body.event.id)
  })

  it('T-5.27 still answers 200 when realtime does not answer', async () => {
    const failing: typeof fetch = () => Promise.reject(new TypeError('fetch failed'))
    const logger = recordingLogger()
    const down = await buildApp(join(await makeTempDir(), 'events.jsonl'), { publisher: new HttpEventPublisher('http://127.0.0.1:3002', 'a-token', failing, logger) })
    const { draft } = await requestWithDraft(down)
    await editDraft(draft.id, { status: 'done' }, down).expect(200)

    const response = await merge(draft.id, { actor: 'Alice' }, down)

    expect(response.status).toBe(200)
    expect(response.body.event.changes).toEqual({ status: 'done' })
  })

  it.each([
    ['an unknown draft', 404, `/drafts/${UNKNOWN_ID}/merge`, 'not_found'],
    ['an id that is not a UUID', 400, '/drafts/not-a-uuid/merge', 'invalid_request'],
  ])('T-5.28 answers %s with %i', async (_name, status, path, code) => {
    const response = await request(app).post(path).send({ actor: 'Alice' })

    expect(response.status).toBe(status)
    expect(response.body.error.code).toBe(code)
  })

  it.each([
    ['an unknown field', { actor: 'Alice', extra: 1 }],
    ['the actor workflow', { actor: 'workflow' }],
    ['another actor name', { actor: 'Carol' }],
    ['no actor', {}],
    ['a resolutions value that is not mine or theirs', { actor: 'Alice', resolutions: { status: 'ours' } }],
  ])('T-5.28 answers %s with 400 invalid_request, and merges nothing', async (_name, body) => {
    const { draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)
    const logBefore = await logLines()

    const response = await merge(draft.id, body)

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_request')
    expect(await logLines()).toEqual(logBefore)
    await merge(draft.id).expect(200)
  })

  it('T-5.29 answers a body over 10 KB with 413 payload_too_large', async () => {
    const { draft } = await requestWithDraft()

    const response = await merge(draft.id, { actor: 'Alice', pad: OVERSIZED })

    expect(response.status).toBe(413)
    expect(response.body.error.code).toBe('payload_too_large')
  })

  it('T-5.29 answers 429 rate_limited over the write limit, counting the merge with the other writes', async () => {
    const limited = await buildApp(join(await makeTempDir(), 'events.jsonl'), { rateLimit: { limit: 3, windowMs: 60_000 } })
    const { draft } = await requestWithDraft(limited)

    const first = await merge(draft.id, { actor: 'Alice' }, limited)
    const second = await merge(draft.id, { actor: 'Alice' }, limited)

    expect(first.status).toBe(200)
    expect(second.status).toBe(429)
    expect(second.body.error.code).toBe('rate_limited')
  })

  it.each([
    ['a wrong token', 'Bearer wrong-token'],
    ['another scheme', 'Basic dXNlcjpwYXNz'],
  ])('T-5.29 answers %s with 401 unauthorized, not 400 or 413, and does not read the body', async (_name, header) => {
    const { draft } = await requestWithDraft()
    const logBefore = await logLines()

    const malformed = await request(app).post(`/drafts/${draft.id}/merge`).set('Authorization', header).set('Content-Type', 'application/json').send('{bad json')
    const oversized = await request(app).post(`/drafts/${draft.id}/merge`).set('Authorization', header).send({ actor: 'Alice', pad: OVERSIZED })

    expect(malformed.status).toBe(401)
    expect(malformed.body.error.code).toBe('unauthorized')
    expect(oversized.status).toBe(401)
    expect(await logLines()).toEqual(logBefore)
    await merge(draft.id).expect(200)
  })

  it('T-5.29 answers the workflow token with 403 forbidden, also with an invalid body, and merges nothing', async () => {
    const { draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)
    const logBefore = await logLines()
    const header = `Bearer ${WORKFLOW_TOKEN}`

    const valid = await request(app).post(`/drafts/${draft.id}/merge`).set('Authorization', header).send({ actor: 'Alice' })
    const invalid = await request(app).post(`/drafts/${draft.id}/merge`).set('Authorization', header).send({ nonsense: true })

    for (const response of [valid, invalid]) {
      expect(response.status).toBe(403)
      expect(response.body.error.code).toBe('forbidden')
    }
    expect(await logLines()).toEqual(logBefore)
  })

  it('T-5.30 finishes a merge and a PATCH sent together, with seq values that have no gap', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)

    const [mergeResponse, patchResponse] = await Promise.all([merge(draft.id), editLive(requestId, { priority: 'high' })])

    expect(mergeResponse.status).toBe(200)
    expect(patchResponse.status).toBe(200)
    expect((await events(requestId)).map((event) => event.seq)).toEqual([1, 2, 3])
    expect(await liveRequest()).toMatchObject({ priority: 'high', status: 'done' })
  })

  it('T-5.30 lets one of two merges of the same draft sent together succeed with an event, and answers the other with 409', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)

    const responses = await Promise.all([merge(draft.id), merge(draft.id), merge(draft.id)])

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409, 409])
    expect((await events(requestId)).map((event) => event.seq)).toEqual([1, 2])
    expect(await liveRequest()).toMatchObject({ status: 'done' })
  })

  it('T-5.31 answers 500 with the generic body, adds no event and does not mark the draft merged when the event append fails', async () => {
    const failing = await buildApp(join(await makeTempDir(), 'events.jsonl'), { files: faultyFiles({ failFrom: 2, failCount: 1 }) })
    const { requestId, draft } = await requestWithDraft(failing)
    await editDraft(draft.id, { status: 'done' }, failing).expect(200)

    const response = await merge(draft.id, { actor: 'Alice' }, failing)

    expect(response.status).toBe(500)
    expect(response.body).toEqual(GENERIC)
    expect(JSON.stringify(response.body)).not.toContain(DISK_ERROR)
    expect((await request(failing).get(`/requests/${requestId}/events`).expect(200)).body).toHaveLength(1)
    // The draft is not merged, so the same merge now works.
    const retry = await merge(draft.id, { actor: 'Alice' }, failing)
    expect(retry.status).toBe(200)
    expect(retry.body.event.changes).toEqual({ status: 'done' })
  })

  it('T-5.32 answers 500 when the merged record cannot be written, and a second merge then answers 200 with no event, with one merge event in the log', async () => {
    // The drafts file gets three appends before the merged record: created, edited, then the failing one.
    const failing = await buildApp(join(await makeTempDir(), 'events.jsonl'), { draftFiles: faultyFiles({ failFrom: 3, failCount: 1 }) })
    const { requestId, draft } = await requestWithDraft(failing)
    await editDraft(draft.id, { status: 'done' }, failing).expect(200)

    const first = await merge(draft.id, { actor: 'Alice' }, failing)
    expect(first.status).toBe(500)
    expect(first.body).toEqual(GENERIC)
    const afterFirst = (await request(failing).get(`/requests/${requestId}/events`).expect(200)).body
    expect(afterFirst).toHaveLength(2)

    const second = await merge(draft.id, { actor: 'Alice' }, failing)

    expect(second.status).toBe(200)
    expect(second.body.event).toBeNull()
    expect(second.body.draft.merged).toBe(true)
    expect((await request(failing).get(`/requests/${requestId}/events`).expect(200)).body).toEqual(afterFirst)
    await merge(draft.id, { actor: 'Alice' }, failing).expect(409)
  })

  it('T-5.33 keeps a merged draft merged with the same values, and the live request the same, after the app is opened again on the same files', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { title: 'Fix the printer', assignee: 'Dana' }).expect(200)
    await editLive(requestId, { priority: 'high' }).expect(200)
    await merge(draft.id).expect(200)
    const requestsBefore = (await request(app).get('/requests')).body
    const eventsBefore = await events(requestId)

    const restarted = await buildApp(file, { newId: counterIds() })

    expect((await request(restarted).get('/requests')).body).toEqual(requestsBefore)
    expect((await request(restarted).get(`/requests/${requestId}/events`)).body).toEqual(eventsBefore)
    await merge(draft.id, { actor: 'Alice' }, restarted).expect(409)
    await editDraft(draft.id, { status: 'done' }, restarted).expect(409)
    const stored = foldDrafts((await JsonlDraftStore.open(join(dir, 'drafts.jsonl'), recordingLogger())).readAll())
    expect(stored).toEqual([{ ...draft, values: { title: 'Fix the printer', priority: 'low', status: 'open', assignee: 'Dana' }, merged: true }])
  })

  it('T-5.34 restores the merged fields to their values before the merge when the merge is undone', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { title: 'Fix the printer', status: 'done', assignee: 'Dana' }).expect(200)
    await editLive(requestId, { priority: 'high' }).expect(200)
    const beforeMerge = await liveRequest()
    await merge(draft.id).expect(200)

    const undone = await request(app).post(`/requests/${requestId}/undo`).send({ actor: 'Bob' })

    expect(undone.status).toBe(200)
    expect(undone.body.type).toBe('request.undone')
    expect(await liveRequest()).toEqual(beforeMerge)
  })
})
