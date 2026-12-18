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
import { GENERIC_ERROR_MESSAGE, TrackerError, type TrackerClient } from './TrackerClient'

// Validation details help while developing and are never logged in production builds.
function logInvalidResponse(issues: unknown): void {
  if (process.env.NODE_ENV === 'development') console.error('Invalid response from history', issues)
}

function invalidResponse(issues: unknown): TrackerError {
  logInvalidResponse(issues)
  return new TrackerError({ kind: 'invalid_response', message: GENERIC_ERROR_MESSAGE })
}

export class HttpClient implements TrackerClient {
  private readonly baseUrl: string

  constructor(
    baseUrl: string,
    private readonly fetchFn: typeof fetch,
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

  private async send<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    let response: Response
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, init)
    } catch {
      throw new TrackerError({ kind: 'network', message: GENERIC_ERROR_MESSAGE })
    }

    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw invalidResponse('The response body is not JSON')
    }

    if (response.ok) {
      const parsed = schema.safeParse(body)
      if (!parsed.success) throw invalidResponse(parsed.error.issues)
      return parsed.data
    }

    const parsedError = apiErrorSchema.safeParse(body)
    if (!parsedError.success) throw invalidResponse(parsedError.error.issues)
    const { code, message } = parsedError.data.error
    throw new TrackerError({ kind: 'api', status: response.status, code, message })
  }
}
