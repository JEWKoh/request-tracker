import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpClient } from './HttpClient'
import { TrackerError } from './TrackerClient'
import { created, eventId, REQUEST_A } from '../testing/events'

const BASE_URL = 'http://history.test'
const GENERIC_MESSAGE = 'Something went wrong. Please try again.'
const DRAFT_ID = '00000000-0000-4000-8000-d00000000001'
const DRAFT = {
  id: DRAFT_ID,
  requestId: REQUEST_A,
  branchEventId: eventId(1),
  values: { title: 'Fix login', priority: 'normal', status: 'open', assignee: null },
  merged: false,
}
const CONFLICT = { field: 'assignee', mine: 'Bob', theirs: 'on-call' }

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function clientAnswering(response: Response | Error) {
  const fetchFn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    if (response instanceof Error) throw response
    return response
  })
  return { client: new HttpClient(BASE_URL, fetchFn), fetchFn }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('HttpClient.createDraft', () => {
  it('T-5.45 sends POST /requests/:id/drafts with { actor, eventId } and a JSON header, and returns the parsed Draft', async () => {
    const { client, fetchFn } = clientAnswering(jsonResponse(201, DRAFT))

    const draft = await client.createDraft(REQUEST_A, { actor: 'Bob', eventId: eventId(1) })

    expect(draft).toEqual(DRAFT)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(`${BASE_URL}/requests/${REQUEST_A}/drafts`)
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(String(init?.body))).toEqual({ actor: 'Bob', eventId: eventId(1) })
  })

  it('T-5.45 throws a TrackerError of kind api for a 404 from history', async () => {
    const { client } = clientAnswering(jsonResponse(404, { error: { code: 'not_found', message: 'Event not found.' } }))

    const error = await client.createDraft(REQUEST_A, { actor: 'Alice', eventId: eventId(9) }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'api', status: 404, code: 'not_found', message: 'Event not found.' })
  })
})

describe('HttpClient.mergeDraft', () => {
  const mergeUrl = `${BASE_URL}/drafts/${DRAFT_ID}/merge`

  it('T-5.46 returns merged with the event for a 200 that has an event', async () => {
    const event = created(2, REQUEST_A, 'Fix login')
    const { client, fetchFn } = clientAnswering(jsonResponse(200, { draft: { ...DRAFT, merged: true }, event }))

    const result = await client.mergeDraft(DRAFT_ID, { actor: 'Alice', resolutions: { assignee: 'mine' } })

    expect(result).toEqual({ kind: 'merged', draft: { ...DRAFT, merged: true }, event })
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(mergeUrl)
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(String(init?.body))).toEqual({ actor: 'Alice', resolutions: { assignee: 'mine' } })
  })

  it('T-5.46 returns merged with a null event for a 200 that has nothing to apply, and sends no resolutions when there are none', async () => {
    const { client, fetchFn } = clientAnswering(jsonResponse(200, { draft: { ...DRAFT, merged: true }, event: null }))

    const result = await client.mergeDraft(DRAFT_ID, { actor: 'Bob' })

    expect(result).toEqual({ kind: 'merged', draft: { ...DRAFT, merged: true }, event: null })
    expect(JSON.parse(String(fetchFn.mock.calls[0][1]?.body))).toEqual({ actor: 'Bob' })
  })

  it('T-5.46 returns conflict with the list for a 409 that has conflicts', async () => {
    const body = { error: { code: 'conflict', message: 'Some fields changed on both sides.', conflicts: [CONFLICT] } }
    const { client } = clientAnswering(jsonResponse(409, body))

    expect(await client.mergeDraft(DRAFT_ID, { actor: 'Alice' })).toEqual({ kind: 'conflict', conflicts: [CONFLICT] })
  })

  it('T-5.46 throws a TrackerError with status 409 and code conflict for a 409 with no conflicts', async () => {
    const { client } = clientAnswering(jsonResponse(409, { error: { code: 'conflict', message: 'This draft is already merged.' } }))

    const error = await client.mergeDraft(DRAFT_ID, { actor: 'Alice' }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'api', status: 409, code: 'conflict', message: 'This draft is already merged.' })
  })

  it('T-5.46 throws a TrackerError with the generic message for a 409 whose conflicts are invalid', async () => {
    const body = { error: { code: 'conflict', message: 'x', conflicts: [{ field: 'owner', mine: 'a', theirs: 'b' }] } }
    const { client } = clientAnswering(jsonResponse(409, body))

    const error = await client.mergeDraft(DRAFT_ID, { actor: 'Alice' }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'invalid_response', message: GENERIC_MESSAGE })
  })

  it('T-5.46 throws a TrackerError of kind api for a 404 from history', async () => {
    const { client } = clientAnswering(jsonResponse(404, { error: { code: 'not_found', message: 'Draft not found.' } }))

    const error = await client.mergeDraft(DRAFT_ID, { actor: 'Alice' }).catch((e: unknown) => e)

    expect(error).toMatchObject({ kind: 'api', status: 404, code: 'not_found' })
  })
})

describe('HttpClient draft calls on bad answers', () => {
  const calls = [
    ['createDraft', (client: HttpClient) => client.createDraft(REQUEST_A, { actor: 'Alice', eventId: eventId(1) })],
    ['mergeDraft', (client: HttpClient) => client.mergeDraft(DRAFT_ID, { actor: 'Alice' })],
  ] as const

  it.each(calls)('T-5.47 %s throws the generic message for an invalid response', async (_name, call) => {
    const { client } = clientAnswering(jsonResponse(200, { draft: 'nope' }))

    const error = await call(client).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'invalid_response', message: GENERIC_MESSAGE })
  })

  it.each(calls)('T-5.47 %s throws the generic message when the body is not JSON', async (_name, call) => {
    const { client } = clientAnswering(new Response('<html>', { status: 502 }))

    const error = await call(client).catch((e: unknown) => e)

    expect(error).toMatchObject({ kind: 'invalid_response', message: GENERIC_MESSAGE })
  })

  it.each(calls)('T-5.47 %s throws the generic message when fetch rejects', async (_name, call) => {
    const { client } = clientAnswering(new TypeError('Failed to fetch'))

    const error = await call(client).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'network', message: GENERIC_MESSAGE })
  })

  it.each(calls)('T-5.47 %s logs the validation issues in development only', async (_name, call) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client } = clientAnswering(jsonResponse(200, { draft: 'nope' }))

    vi.stubEnv('NODE_ENV', 'production')
    await call(client).catch(() => {})
    expect(log).not.toHaveBeenCalled()

    vi.stubEnv('NODE_ENV', 'development')
    await call(client).catch(() => {})
    expect(log).toHaveBeenCalledTimes(1)
  })
})
