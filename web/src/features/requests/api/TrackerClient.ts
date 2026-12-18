import type { CreateRequestInput, Event, ListRequestsResponse, UndoInput, UpdateRequestInput } from './schemas'

export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

// The only error a TrackerClient throws. `message` is always safe to show.
// `status` and `code` are set only when `kind` is 'api'.
export class TrackerError extends Error {
  readonly kind: 'api' | 'network' | 'invalid_response'
  readonly status?: number
  readonly code?: string

  constructor(init: { kind: TrackerError['kind']; message: string; status?: number; code?: string }) {
    super(init.message)
    this.name = 'TrackerError'
    this.kind = init.kind
    this.status = init.status
    this.code = init.code
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof TrackerError ? error.message : GENERIC_ERROR_MESSAGE
}

export interface TrackerClient {
  listRequests(): Promise<ListRequestsResponse>
  createRequest(input: CreateRequestInput): Promise<Event>
  updateRequest(id: string, input: UpdateRequestInput): Promise<Event>
  listEvents(id: string): Promise<Event[]>
  undo(id: string, input: UndoInput): Promise<Event>
}
