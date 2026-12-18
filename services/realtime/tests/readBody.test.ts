import type { IncomingMessage } from 'node:http'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/routes/apiError.js'
import { MAX_BODY_BYTES, readBody } from '../src/routes/readBody.js'

// A request that declares its length and holds the bytes it declared, so a test can see whether they were read.
function requestDeclaring(length: number, body: string): IncomingMessage & PassThrough {
  const req = new PassThrough() as IncomingMessage & PassThrough
  req.headers = { 'content-length': String(length) }
  req.end(body)
  return req
}

describe('readBody', () => {
  it('T-2.76 rejects with 413 before reading anything when Content-Length is over the limit', async () => {
    const req = requestDeclaring(MAX_BODY_BYTES + 1, 'x'.repeat(MAX_BODY_BYTES + 1))

    const error = await readBody(req).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 413, code: 'payload_too_large' })
    expect(req.listenerCount('data')).toBe(0)
    expect(req.readableFlowing).toBeNull()
    expect(req.readableLength).toBe(MAX_BODY_BYTES + 1)
  })

  it('T-2.76 reads the body when Content-Length is exactly the limit', async () => {
    const body = 'x'.repeat(MAX_BODY_BYTES)

    await expect(readBody(requestDeclaring(body.length, body))).resolves.toBe(body)
  })
})
