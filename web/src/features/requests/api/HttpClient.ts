import type { z } from 'zod'
import {
  apiErrorSchema,
  eventListSchema,
  eventSchema,
  listRequestsResponseSchema,
  type CreateRequestInput,
  type Event,
  type ListRequestsResponse,
  type UndoInput,
  type UpdateRequestInput,
} from './schemas'
import {
  conflictErrorSchema,
  draftSchema,
  mergeResponseSchema,
  type CreateDraftInput,
  type Draft,
  type MergeDraftInput,
} from './draftSchemas'
import type { DraftClient, MergeResult } from './DraftClient'
import { GENERIC_ERROR_MESSAGE, TrackerError, type TrackerClient } from './TrackerClient'

// Validation details help while developing and are never logged in production builds.
function logInvalidResponse(issues: unknown): void {
  if (process.env.NODE_ENV === 'development') console.error('Invalid response from history', issues)
}

function invalidResponse(issues: unknown): TrackerError {
  logInvalidResponse(issues)
  return new TrackerError({ kind: 'invalid_response', message: GENERIC_ERROR_MESSAGE })
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw invalidResponse(parsed.error.issues)
  return parsed.data
}

function apiError(status: number, body: unknown): TrackerError {
  const parsedError = apiErrorSchema.safeParse(body)
  if (!parsedError.success) return invalidResponse(parsedError.error.issues)
  const { code, message } = parsedError.data.error
  return new TrackerError({ kind: 'api', status, code, message })
}

// How long history has to answer before the call fails as a network error.
export const REQUEST_TIMEOUT_MS = 10_000

export class HttpClient implements TrackerClient, DraftClient {
  private readonly baseUrl: string

  constructor(
    baseUrl: string,
    private readonly fetchFn: typeof fetch,
    private readonly timeoutMs: number = REQUEST_TIMEOUT_MS,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  listRequests(): Promise<ListRequestsResponse> {
    return this.send('/requests', listRequestsResponseSchema)
  }

  createRequest(input: CreateRequestInput): Promise<Event> {
    return this.send('/requests', eventSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  }

  updateRequest(id: string, input: UpdateRequestInput): Promise<Event> {
    return this.send(`/requests/${encodeURIComponent(id)}`, eventSchema, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  }

  listEvents(id: string): Promise<Event[]> {
    return this.send(`/requests/${encodeURIComponent(id)}/events`, eventListSchema)
  }

  undo(id: string, input: UndoInput): Promise<Event> {
    return this.send(`/requests/${encodeURIComponent(id)}/undo`, eventSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  }

  createDraft(requestId: string, input: CreateDraftInput): Promise<Draft> {
    return this.send(`/requests/${encodeURIComponent(requestId)}/drafts`, draftSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  }

  async mergeDraft(draftId: string, input: MergeDraftInput): Promise<MergeResult> {
    const { ok, status, body } = await this.fetchJson(`/drafts/${encodeURIComponent(draftId)}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (ok) return { kind: 'merged', ...parseBody(mergeResponseSchema, body) }

    // The conflict list is the one 409 body that the ordinary error schema rejects.
    if (status === 409) {
      const conflict = conflictErrorSchema.safeParse(body)
      if (conflict.success) return { kind: 'conflict', conflicts: conflict.data.error.conflicts }
    }
    throw apiError(status, body)
  }

  private async send<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const { ok, status, body } = await this.fetchJson(path, init)
    if (ok) return parseBody(schema, body)
    throw apiError(status, body)
  }

  // Calls history and reads the JSON body. A network failure or a body that is not JSON is a TrackerError.
  private async fetchJson(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: unknown }> {
    let response: Response
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(this.timeoutMs) })
    } catch {
      throw new TrackerError({ kind: 'network', message: GENERIC_ERROR_MESSAGE })
    }

    try {
      return { ok: response.ok, status: response.status, body: await response.json() }
    } catch {
      throw invalidResponse('The response body is not JSON')
    }
  }
}
