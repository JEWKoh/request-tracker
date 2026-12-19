import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PORTS, startSystem, type System } from '../support/system.js'
import { waitFor } from '../support/waitFor.js'

const HISTORY = `http://127.0.0.1:${PORTS.history}`
const WORKFLOW = `http://127.0.0.1:${PORTS.workflow}`

type EventBody = { id: string; requestId: string; type: string; actor: string; changes: Record<string, unknown> }
type RunBody = { eventId: string; requestId: string; status: string }

let system: System | undefined

beforeAll(async () => {
  system = await startSystem()
})

afterAll(async () => {
  await system?.stop()
})

async function createHighPriorityRequest(): Promise<EventBody> {
  const response = await fetch(`${HISTORY}/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: `Automation ${randomBytes(4).toString('hex')}`, priority: 'high', actor: 'Alice' }),
  })
  expect(response.status).toBe(201)
  return (await response.json()) as EventBody
}

async function listEvents(requestId: string): Promise<EventBody[]> {
  const response = await fetch(`${HISTORY}/requests/${requestId}/events`)
  return (await response.json()) as EventBody[]
}

async function listRuns(): Promise<RunBody[]> {
  const response = await fetch(`${WORKFLOW}/runs`)
  return (await response.json()) as RunBody[]
}

describe('a high priority request ends up assigned to on-call', () => {
  it('T-4.7 its events include an update by workflow that sets the assignee to on-call', async () => {
    const created = await createHighPriorityRequest()

    const assignment = await waitFor(
      async () => (await listEvents(created.requestId)).find((event) => event.type === 'request.updated' && event.actor === 'workflow'),
      { timeoutMs: 10_000, description: 'the assignment by workflow' },
    )

    expect(assignment.changes).toEqual({ assignee: 'on-call' })
  })

  it('T-4.8 workflow has a succeeded run for the creation event', async () => {
    const created = await createHighPriorityRequest()
    await waitFor(async () => (await listEvents(created.requestId)).length === 2, { timeoutMs: 10_000, description: 'the assignment' })

    const run = await waitFor(async () => (await listRuns()).find((candidate) => candidate.eventId === created.id && candidate.status === 'succeeded'), {
      timeoutMs: 10_000,
      description: 'a succeeded run for the creation event',
    })

    expect(run.requestId).toBe(created.requestId)
  })
})

describe('a request created while workflow is stopped is processed after it restarts', () => {
  // T-4.10 continues from T-4.9, in this order.
  let waiting: EventBody | undefined

  it('T-4.9 history answers 201 for a high priority request while workflow is stopped', async () => {
    await system?.stopWorkflow()
    await expect(fetch(`${WORKFLOW}/health`)).rejects.toThrow()

    waiting = await createHighPriorityRequest()

    expect(waiting.type).toBe('request.created')
  })

  it('T-4.10 the request is assigned to on-call after workflow starts again with the same data dir', async () => {
    expect(waiting).toBeDefined()
    await system?.startWorkflow()

    const assignment = await waitFor(
      async () => (await listEvents(waiting?.requestId ?? '')).find((event) => event.type === 'request.updated' && event.actor === 'workflow'),
      { timeoutMs: 20_000, description: 'the assignment after workflow restarted' },
    )

    expect(assignment.changes).toEqual({ assignee: 'on-call' })
  })
})
