import { z } from 'zod'
import {
  createRequestInputSchema,
  undoInputSchema,
  updateRequestInputSchema,
  type Event,
  type ListRequestsResponse,
} from '../schemas'
import { buildUndo } from './buildUndo'
import { reduce } from './reducer'

// An in-memory copy of the Part 1 history behavior. The test fake and DemoClient use it.
// Each operation that can fail returns an Outcome, with the status, code and message
// that history would send.
export type EngineError = { status: number; code: string; message: string }
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: EngineError }

export type Engine = {
  list(): ListRequestsResponse
  events(): readonly Event[]
  create(input: unknown): Outcome<Event>
  update(id: string, input: unknown): Outcome<Event>
  listEvents(id: string): Outcome<Event[]>
  undo(id: string, input: unknown): Outcome<Event>
  // What the mock workflow does in demo mode: set the assignee of a high priority, unassigned request to on-call, as workflow.
  assignOnCall(id: string): Outcome<Event>
}

export type EngineOptions = {
  events?: readonly Event[]
  now?: () => Date
  newId?: () => string
}

const invalidRequest: Outcome<never> = {
  ok: false,
  error: { status: 400, code: 'invalid_request', message: 'The request is invalid.' },
}

const notFound: Outcome<never> = {
  ok: false,
  error: { status: 404, code: 'not_found', message: 'Request not found.' },
}

const nothingToUndo: Outcome<never> = {
  ok: false,
  error: { status: 409, code: 'nothing_to_undo', message: 'There is nothing to undo.' },
}

const preconditionFailed: Outcome<never> = {
  ok: false,
  error: {
    status: 409,
    code: 'precondition_failed',
    message: 'The request is no longer high priority and unassigned.',
  },
}

export function createEngine(options: EngineOptions = {}): Engine {
  const events: Event[] = [...(options.events ?? [])]
  const now = options.now ?? (() => new Date())
  const newId = options.newId ?? (() => crypto.randomUUID())

  return {
    list: () => ({ requests: reduce(events), lastSeq: events.at(-1)?.seq ?? 0 }),

    events: () => events,

    create(input) {
      const parsed = createRequestInputSchema.safeParse(input)
      if (!parsed.success) return invalidRequest
      const { title, priority, actor } = parsed.data
      const event: Event = {
        id: newId(),
        seq: (events.at(-1)?.seq ?? 0) + 1,
        requestId: newId(),
        type: 'request.created',
        actor,
        at: now().toISOString(),
        changes: { title, priority: priority ?? 'normal', status: 'open', assignee: null },
      }
      events.push(event)
      return { ok: true, value: event }
    },

    // Checks run in history's order: validation (400), lookup (404), then the no-op check (400).
    update(id, input) {
      const parsed = updateRequestInputSchema.safeParse(input)
      if (!z.uuid().safeParse(id).success || !parsed.success) return invalidRequest
      const current = reduce(events).find((request) => request.id === id)
      if (!current) return notFound
      const { actor, changes } = parsed.data
      const isNoOp = Object.entries(changes).every(([field, value]) => current[field as keyof typeof current] === value)
      if (isNoOp) return invalidRequest
      const event: Event = {
        id: newId(),
        seq: (events.at(-1)?.seq ?? 0) + 1,
        requestId: id,
        type: 'request.updated',
        actor,
        at: now().toISOString(),
        changes,
      }
      events.push(event)
      return { ok: true, value: event }
    },

    listEvents(id) {
      if (!z.uuid().safeParse(id).success) return invalidRequest
      if (!events.some((event) => event.requestId === id)) return notFound
      return { ok: true, value: events.filter((event) => event.requestId === id) }
    },

    // Checks run in history's order for workflow: lookup (404), then the precondition (409).
    assignOnCall(id) {
      const current = reduce(events).find((request) => request.id === id)
      if (!current) return notFound
      if (current.priority !== 'high' || current.assignee !== null) return preconditionFailed
      const event: Event = {
        id: newId(),
        seq: (events.at(-1)?.seq ?? 0) + 1,
        requestId: id,
        type: 'request.updated',
        actor: 'workflow',
        at: now().toISOString(),
        changes: { assignee: 'on-call' },
      }
      events.push(event)
      return { ok: true, value: event }
    },

    // Checks run in history's order: validation (400), lookup (404), then nothing to undo (409).
    undo(id, input) {
      const parsed = undoInputSchema.safeParse(input)
      if (!z.uuid().safeParse(id).success || !parsed.success) return invalidRequest
      if (!events.some((event) => event.requestId === id)) return notFound
      const plan = buildUndo(events, id)
      if (!plan) return nothingToUndo
      const event: Event = {
        id: newId(),
        seq: (events.at(-1)?.seq ?? 0) + 1,
        requestId: id,
        type: 'request.undone',
        actor: parsed.data.actor,
        at: now().toISOString(),
        changes: plan.changes,
        undoes: plan.target.id,
      }
      events.push(event)
      return { ok: true, value: event }
    },
  }
}
