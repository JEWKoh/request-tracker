import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Express } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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

const CONFLICT_MESSAGE = 'Some fields changed on both sides.'

type Values = { title: string; priority: string; status: string; assignee: string | null }
type Draft = { id: string; requestId: string; branchEventId: string; values: Values; merged: boolean }

// A request 'Fix printer' (normal, open, unassigned) and a draft branched from its creation event.
async function requestWithDraft(priority = 'normal') {
  const createdEvent = (await request(app).post('/requests').send({ title: 'Fix printer', priority, actor: 'Alice' }).expect(201)).body
  const draft: Draft = (
    await request(app).post(`/requests/${createdEvent.requestId}/drafts`).send({ actor: 'Alice', eventId: createdEvent.id }).expect(201)
  ).body
  return { requestId: createdEvent.requestId as string, draft }
}

const editDraft = (draftId: string, changes: unknown) => request(app).patch(`/drafts/${draftId}`).send({ actor: 'Bob', changes })
const editLive = (requestId: string, changes: unknown) => request(app).patch(`/requests/${requestId}`).send({ actor: 'Bob', changes })
const merge = (draftId: string, body: unknown = { actor: 'Alice' }) => request(app).post(`/drafts/${draftId}/merge`).send(body as object)

const liveRequest = async () => (await request(app).get('/requests').expect(200)).body.requests[0] as Values & { id: string }
const events = async (requestId: string) => (await request(app).get(`/requests/${requestId}/events`).expect(200)).body as { id: string; seq: number; changes: unknown }[]
const logLines = async () => (await readFile(file, 'utf8')).split('\n').filter((l) => l !== '')
const draftsText = () => readFile(join(dir, 'drafts.jsonl'), 'utf8')

// The draft sets the assignee to Bob and the live request sets it to on-call, so the assignee is a conflicting field.
async function assigneeConflict() {
  const { requestId, draft } = await requestWithDraft()
  await editDraft(draft.id, { assignee: 'Bob' }).expect(200)
  await editLive(requestId, { assignee: 'on-call' }).expect(200)
  return { requestId, draft }
}

describe('conflicts: scenarios', () => {
  it('F-5.7 succeeds with no conflict when the draft and the live request both set the priority to high', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { priority: 'high' }).expect(200)
    await editLive(requestId, { priority: 'high' }).expect(200)

    const response = await merge(draft.id)

    expect(response.status).toBe(200)
    expect(response.body.draft.merged).toBe(true)
    expect((await liveRequest()).priority).toBe('high')
  })

  it('F-5.8 reports a conflict that lists the assignee with both values, and changes nothing', async () => {
    const { requestId, draft } = await assigneeConflict()
    const eventsBefore = await events(requestId)
    const draftsBefore = await draftsText()

    const response = await merge(draft.id)

    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('conflict')
    expect(response.body.error.conflicts).toEqual([{ field: 'assignee', mine: 'Bob', theirs: 'on-call' }])
    expect(await events(requestId)).toEqual(eventsBefore)
    expect(await draftsText()).toBe(draftsBefore)
    expect((await liveRequest()).assignee).toBe('on-call')
  })

  it('F-5.9 keeps the live assignee and adds no event change for it when I resolve with theirs', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { title: 'Fix the printer', assignee: 'Bob' }).expect(200)
    await editLive(requestId, { assignee: 'on-call' }).expect(200)

    const response = await merge(draft.id, { actor: 'Alice', resolutions: { assignee: 'theirs' } })

    expect(response.status).toBe(200)
    expect(response.body.event.changes).toEqual({ title: 'Fix the printer' })
    expect(await liveRequest()).toMatchObject({ title: 'Fix the printer', assignee: 'on-call' })
  })

  it('F-5.9 adds no event at all when theirs is the only change', async () => {
    const { requestId, draft } = await assigneeConflict()
    const eventsBefore = await events(requestId)

    const response = await merge(draft.id, { actor: 'Alice', resolutions: { assignee: 'theirs' } })

    expect(response.status).toBe(200)
    expect(response.body.event).toBeNull()
    expect(response.body.draft.merged).toBe(true)
    expect(await events(requestId)).toEqual(eventsBefore)
  })
})

describe('POST /drafts/:draftId/merge with conflicts', () => {
  it('T-5.39 answers 409 conflict with the exact error body and a conflicts list, and leaves the draft and the log unchanged', async () => {
    const { draft } = await assigneeConflict()
    const logBefore = await logLines()
    const draftsBefore = await draftsText()
    const publishedBefore = publisher.published.length

    const response = await merge(draft.id)

    expect(response.status).toBe(409)
    expect(response.body).toEqual({
      error: { code: 'conflict', message: CONFLICT_MESSAGE, conflicts: [{ field: 'assignee', mine: 'Bob', theirs: 'on-call' }] },
    })
    expect(await logLines()).toEqual(logBefore)
    expect(await draftsText()).toBe(draftsBefore)
    expect(publisher.published).toHaveLength(publishedBefore)
    await editDraft(draft.id, { status: 'done' }).expect(200)
  })

  it('T-5.39 reports a conflict between null and a value', async () => {
    const { requestId } = await requestWithDraft()
    await editLive(requestId, { assignee: 'Dana' }).expect(200)
    const branchEvent = (await events(requestId)).at(-1)
    const draft: Draft = (await request(app).post(`/requests/${requestId}/drafts`).send({ actor: 'Alice', eventId: branchEvent?.id }).expect(201)).body
    await editDraft(draft.id, { assignee: null }).expect(200)
    await editLive(requestId, { assignee: 'Eli' }).expect(200)

    const response = await merge(draft.id)

    expect(response.status).toBe(409)
    expect(response.body.error.conflicts).toEqual([{ field: 'assignee', mine: null, theirs: 'Eli' }])
  })

  it('T-5.40 treats a change by the workflow token as a normal change on the live side', async () => {
    const { requestId, draft } = await requestWithDraft('high')
    await editDraft(draft.id, { assignee: 'Bob' }).expect(200)
    await request(app).patch(`/requests/${requestId}`).set('Authorization', `Bearer ${WORKFLOW_TOKEN}`).send({ changes: { assignee: 'on-call' } }).expect(200)

    const response = await merge(draft.id)

    expect(response.status).toBe(409)
    expect(response.body.error.conflicts).toEqual([{ field: 'assignee', mine: 'Bob', theirs: 'on-call' }])
  })

  it('T-5.40 treats the result of an undo as a normal change on the live side', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { priority: 'low' }).expect(200)
    await editLive(requestId, { priority: 'high' }).expect(200)
    await editLive(requestId, { priority: 'normal' }).expect(200)
    // The undo takes the live priority from normal back to high, which differs from the value at the branch point.
    await request(app).post(`/requests/${requestId}/undo`).send({ actor: 'Alice' }).expect(200)
    expect((await liveRequest()).priority).toBe('high')

    const response = await merge(draft.id)

    expect(response.status).toBe(409)
    expect(response.body.error.conflicts).toEqual([{ field: 'priority', mine: 'low', theirs: 'high' }])
  })

  it('T-5.41 applies the mine fields only and keeps the live value of the theirs fields when every conflicting field has a resolution', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { priority: 'low', assignee: 'Bob', status: 'in_progress' }).expect(200)
    await editLive(requestId, { priority: 'high', assignee: 'on-call' }).expect(200)

    const response = await merge(draft.id, { actor: 'Alice', resolutions: { priority: 'theirs', assignee: 'mine' } })

    expect(response.status).toBe(200)
    expect(response.body.event.changes).toEqual({ assignee: 'Bob', status: 'in_progress' })
    expect(response.body.draft.merged).toBe(true)
    expect(await liveRequest()).toMatchObject({ priority: 'high', assignee: 'Bob', status: 'in_progress' })
  })

  it('T-5.41 does not use a resolution for a field that is not conflicting to take or refuse a value', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { status: 'done' }).expect(200)
    await editLive(requestId, { priority: 'high' }).expect(200)

    const response = await merge(draft.id, { actor: 'Alice', resolutions: { status: 'theirs', priority: 'mine' } })

    expect(response.status).toBe(200)
    expect(response.body.event.changes).toEqual({ status: 'done' })
    expect((await liveRequest()).priority).toBe('high')
  })

  it('T-5.42 answers 409 with both conflicting fields in field order when only one has a resolution, and writes nothing', async () => {
    const { requestId, draft } = await requestWithDraft()
    await editDraft(draft.id, { priority: 'low', assignee: 'Bob', title: 'Fix the printer' }).expect(200)
    await editLive(requestId, { priority: 'high', assignee: 'on-call' }).expect(200)
    const logBefore = await logLines()
    const draftsBefore = await draftsText()

    const response = await merge(draft.id, { actor: 'Alice', resolutions: { assignee: 'mine' } })

    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('conflict')
    expect(response.body.error.conflicts).toEqual([
      { field: 'priority', mine: 'low', theirs: 'high' },
      { field: 'assignee', mine: 'Bob', theirs: 'on-call' },
    ])
    expect(await logLines()).toEqual(logBefore)
    expect(await draftsText()).toBe(draftsBefore)
    expect((await liveRequest()).title).toBe('Fix printer')
  })

  it('T-5.43 works out the conflicts again on each attempt: after the live request changes, theirs shows the new live value', async () => {
    const { requestId, draft } = await assigneeConflict()
    const first = await merge(draft.id)
    await editLive(requestId, { assignee: 'Dana' }).expect(200)

    const second = await merge(draft.id)

    expect(first.body.error.conflicts).toEqual([{ field: 'assignee', mine: 'Bob', theirs: 'on-call' }])
    expect(second.status).toBe(409)
    expect(second.body.error.conflicts).toEqual([{ field: 'assignee', mine: 'Bob', theirs: 'Dana' }])
  })

  it('T-5.43 takes the newer live value for theirs when the live request changed after the conflict was shown', async () => {
    const { requestId, draft } = await assigneeConflict()
    await merge(draft.id).expect(409)
    await editLive(requestId, { assignee: 'Dana' }).expect(200)

    const response = await merge(draft.id, { actor: 'Alice', resolutions: { assignee: 'theirs' } })

    expect(response.status).toBe(200)
    expect((await liveRequest()).assignee).toBe('Dana')
  })

  it('T-5.43 never trusts a list of conflicts or a value sent by the caller', async () => {
    const { draft } = await assigneeConflict()
    const logBefore = await logLines()

    const responses = await Promise.all([
      merge(draft.id, { actor: 'Alice', resolutions: { assignee: 'Eve' } }),
      merge(draft.id, { actor: 'Alice', resolutions: { assignee: { value: 'Eve' } } }),
      merge(draft.id, { actor: 'Alice', resolutions: { assignee: null } }),
      merge(draft.id, { actor: 'Alice', resolutions: { color: 'mine' } }),
      merge(draft.id, { actor: 'Alice', conflicts: [{ field: 'assignee', mine: 'Bob', theirs: 'on-call' }] }),
      merge(draft.id, { actor: 'Alice', resolutions: 'mine' }),
    ])

    for (const response of responses) {
      expect(response.status).toBe(400)
      expect(response.body.error.code).toBe('invalid_request')
    }
    expect(await logLines()).toEqual(logBefore)
    expect((await liveRequest()).assignee).toBe('on-call')
  })

  it('T-5.43 accepts a body with no resolutions and a body with empty resolutions in the same way', async () => {
    const { draft } = await assigneeConflict()

    const omitted = await merge(draft.id, { actor: 'Alice' })
    const empty = await merge(draft.id, { actor: 'Alice', resolutions: {} })

    expect(empty.status).toBe(409)
    expect(empty.body).toEqual(omitted.body)
  })
})
