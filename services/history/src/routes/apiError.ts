import type { ErrorRequestHandler } from 'express'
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
  if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.parse.failed') {
    return invalidRequest()
  }
  return null
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  const apiError = toApiError(error)
  if (!apiError) return next(error)
  res.status(apiError.status).json({ error: { code: apiError.code, message: apiError.message } })
}
