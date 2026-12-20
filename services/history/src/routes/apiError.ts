import type { ErrorRequestHandler } from 'express'
import type { Logger } from '../config/logger.js'
import type { Conflict } from '../domain/draft.js'
import {
  DraftConflictError,
  DraftNotFoundError,
  ForbiddenError,
  MergeConflictError,
  NoOpChangeError,
  NotFoundError,
  NothingToUndoError,
  PreconditionFailedError,
} from '../domain/errors.js'

// The body of every non-2xx response (SPEC.md section 5).
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    // Only on a 409 conflict, for a merge with conflicting fields (SPEC.md section 5).
    readonly conflicts?: Conflict[],
  ) {
    super(message)
  }
}

export const invalidRequest = () => new ApiError(400, 'invalid_request', 'The request is invalid.')
export const notFound = () => new ApiError(404, 'not_found', 'Not found.')
export const unauthorized = () => new ApiError(401, 'unauthorized', 'Unauthorized.')
export const forbidden = () => new ApiError(403, 'forbidden', 'Not permitted.')
// A known error, so the error handler does not log each refused write. The cause is logged once, where it happened.
export const eventLogUnavailable = () => new ApiError(500, 'internal_error', 'Something went wrong.')

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error
  if (error instanceof DraftNotFoundError) return notFound()
  if (error instanceof NotFoundError) return new ApiError(404, 'not_found', 'Request not found.')
  if (error instanceof NoOpChangeError) return invalidRequest()
  if (error instanceof MergeConflictError) return new ApiError(409, 'conflict', error.message, error.conflicts)
  if (error instanceof DraftConflictError) return new ApiError(409, 'conflict', 'This draft is already merged.')
  if (error instanceof NothingToUndoError) return new ApiError(409, 'nothing_to_undo', 'There is nothing to undo.')
  if (error instanceof ForbiddenError) return forbidden()
  if (error instanceof PreconditionFailedError) {
    return new ApiError(409, 'precondition_failed', 'The request is no longer high priority and unassigned.')
  }
  const bodyParserType = typeof error === 'object' && error !== null && 'type' in error ? error.type : undefined
  if (bodyParserType === 'entity.parse.failed') return invalidRequest()
  if (bodyParserType === 'entity.too.large') return new ApiError(413, 'payload_too_large', 'The request body is too large.')
  // Any other error from Express or body-parser that carries a 4xx status is the client's mistake.
  const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined
  if (typeof status === 'number' && status >= 400 && status < 500) return invalidRequest()
  return null
}

// Anything that is not an ApiError or a known domain error is a 500. The real error is
// logged here and never sent to the client.
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error, _req, res, next) => {
    if (res.headersSent) return next(error)
    const known = toApiError(error)
    if (!known) logger.error('Unexpected error', error)
    const apiError = known ?? new ApiError(500, 'internal_error', 'Something went wrong.')
    res.status(apiError.status).json({
      error: { code: apiError.code, message: apiError.message, ...(apiError.conflicts ? { conflicts: apiError.conflicts } : {}) },
    })
  }
}
