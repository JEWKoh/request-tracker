import type { ErrorRequestHandler } from 'express'
import type { Logger } from '../config/logger.js'
import { NoOpChangeError, NotFoundError, NothingToUndoError } from '../domain/errors.js'

// The body of every non-2xx response (SPEC.md section 5).
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export const invalidRequest = () => new ApiError(400, 'invalid_request', 'The request is invalid.')
export const notFound = () => new ApiError(404, 'not_found', 'Not found.')

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error
  if (error instanceof NotFoundError) return new ApiError(404, 'not_found', 'Request not found.')
  if (error instanceof NoOpChangeError) return invalidRequest()
  if (error instanceof NothingToUndoError) return new ApiError(409, 'nothing_to_undo', 'There is nothing to undo.')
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
    res.status(apiError.status).json({ error: { code: apiError.code, message: apiError.message } })
  }
}
