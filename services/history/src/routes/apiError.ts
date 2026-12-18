import type { ErrorRequestHandler } from 'express'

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

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (!(error instanceof ApiError)) return next(error)
  res.status(error.status).json({ error: { code: error.code, message: error.message } })
}
