import type { ServerResponse } from 'node:http'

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

export const unauthorized = () => new ApiError(401, 'unauthorized', 'Unauthorized.')
export const invalidRequest = () => new ApiError(400, 'invalid_request', 'The request is invalid.')
export const payloadTooLarge = () => new ApiError(413, 'payload_too_large', 'The request body is too large.')
export const notFound = () => new ApiError(404, 'not_found', 'Not found.')
export const internalError = () => new ApiError(500, 'internal_error', 'Something went wrong.')

export function sendApiError(res: ServerResponse, error: ApiError): void {
  res.writeHead(error.status, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: { code: error.code, message: error.message } }))
}
