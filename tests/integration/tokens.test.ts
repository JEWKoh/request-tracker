import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { PORTS, startSystem, type System, type Tokens, WEB_ORIGIN } from '../support/system.js'
import { waitFor } from '../support/waitFor.js'

const HISTORY = `http://127.0.0.1:${PORTS.history}`
const REALTIME = `http://127.0.0.1:${PORTS.realtime}`
const WORKFLOW = `http://127.0.0.1:${PORTS.workflow}`

type EventBody = { id: string; requestId: string; type: string }
type RunBody = { eventId: string }
// A token to send, chosen from this run's tokens. undefined sends no Authorization header.
type TokenCase = readonly [name: string, token: (tokens: Tokens) => string | undefined]

const NO_TOKEN: TokenCase = ['no token', () => undefined]
// A fresh 64-character random value, which no service was given.
const WRONG_TOKEN: TokenCase = ['a wrong token', () => randomBytes(32).toString('hex')]
const HISTORY_TO_REALTIME: TokenCase = ['the history to realtime token', (tokens) => tokens.historyToRealtime]
const HISTORY_TO_WORKFLOW: TokenCase = ['the history to workflow token', (tokens) => tokens.historyToWorkflow]
const WORKFLOW_TO_HISTORY: TokenCase = ['the workflow to history token', (tokens) => tokens.workflowToHistory]

let system: System | undefined

beforeAll(async () => {
  system = await startSystem()
})

afterAll(async () => {
  await system?.stop()
})

function tokensOfThisRun(): Tokens {
  if (!system) throw new Error('The system is not running.')
  return system.tokens
}

async function send(method: 'POST' | 'PATCH', url: string, token: string | undefined, body: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  return fetch(url, { method, headers, body: JSON.stringify(body) })
}

async function expectApiError(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status)
  expect(await response.json()).toEqual({ error: { code, message: expect.any(String) } })
}

function createdEvent(title: string): Record<string, unknown> {
  return {
    id: randomUUID(),
    seq: 1,
    requestId: randomUUID(),
    type: 'request.created',
    actor: 'Alice',
    at: new Date().toISOString(),
    changes: { title, priority: 'normal', status: 'open', assignee: null },
  }
}

describe('realtime POST /publish', () => {
  const messages: string[] = []
  let socket: WebSocket | undefined

  beforeAll(async () => {
    socket = new WebSocket(`ws://127.0.0.1:${PORTS.realtime}/ws`, { origin: WEB_ORIGIN })
    socket.on('message', (data) => messages.push(data.toString()))
    await waitFor(() => socket?.readyState === WebSocket.OPEN, { timeoutMs: 5_000, description: 'the WebSocket to open' })
  })

  afterAll(() => {
    socket?.terminate()
  })

  it.each([NO_TOKEN, WRONG_TOKEN, HISTORY_TO_WORKFLOW, WORKFLOW_TO_HISTORY])('T-4.11 rejects %s with 401 unauthorized', async (_name, token) => {
    const response = await send('POST', `${REALTIME}/publish`, token(tokensOfThisRun()), createdEvent('Rejected publish'))

    await expectApiError(response, 401, 'unauthorized')
  })

  it('T-4.11 sends nothing to the connected client for the rejected calls: its first message is the later sentinel event', async () => {
    const sentinel = createdEvent('Sentinel')

    const response = await send('POST', `${REALTIME}/publish`, tokensOfThisRun().historyToRealtime, sentinel)
    expect(response.status).toBe(202)

    const first = await waitFor(() => messages[0], { timeoutMs: 5_000, description: 'the first WebSocket message' })
    expect(JSON.parse(first)).toEqual(sentinel)
  })
})

describe('workflow POST /events', () => {
  async function runsFor(eventId: string): Promise<RunBody[]> {
    const response = await fetch(`${WORKFLOW}/runs`)
    const runs = (await response.json()) as RunBody[]
    return runs.filter((run) => run.eventId === eventId)
  }

  it.each([NO_TOKEN, WRONG_TOKEN, HISTORY_TO_REALTIME, WORKFLOW_TO_HISTORY])('T-4.12 rejects %s with 401 unauthorized and creates no run', async (_name, token) => {
    const event = createdEvent('Rejected event')

    const response = await send('POST', `${WORKFLOW}/events`, token(tokensOfThisRun()), event)

    await expectApiError(response, 401, 'unauthorized')
    expect(await runsFor(event.id as string)).toEqual([])
  })
})

describe('history PATCH /requests/:id', () => {
  let created: EventBody | undefined

  async function eventsOfRequest(): Promise<EventBody[]> {
    const response = await fetch(`${HISTORY}/requests/${created?.requestId}/events`)
    return (await response.json()) as EventBody[]
  }

  beforeAll(async () => {
    // With workflow running, the high priority request would be assigned at once, and the events would not stay at one.
    await system?.stopWorkflow()
    const response = await send('POST', `${HISTORY}/requests`, undefined, { title: `Tokens ${randomBytes(4).toString('hex')}`, priority: 'high', actor: 'Alice' })
    expect(response.status).toBe(201)
    created = (await response.json()) as EventBody
  })

  const patch = (token: string | undefined, body: unknown) => send('PATCH', `${HISTORY}/requests/${created?.requestId}`, token, body)

  it.each([WRONG_TOKEN, HISTORY_TO_REALTIME, HISTORY_TO_WORKFLOW])('T-4.13 rejects %s with 401 unauthorized and appends no event', async (_name, token) => {
    const response = await patch(token(tokensOfThisRun()), { changes: { assignee: 'on-call' } })

    await expectApiError(response, 401, 'unauthorized')
    expect(await eventsOfRequest()).toEqual([created])
  })

  it('T-4.14 rejects no token and no actor with 400 invalid_request and appends no event', async () => {
    const response = await patch(undefined, { changes: { assignee: 'on-call' } })

    await expectApiError(response, 400, 'invalid_request')
    expect(await eventsOfRequest()).toEqual([created])
  })
})
