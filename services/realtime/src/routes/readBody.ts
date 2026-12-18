import type { IncomingMessage } from 'node:http'
import { payloadTooLarge } from './apiError.js'

export const MAX_BODY_BYTES = 10 * 1024

// Reads the request body as text. It stops reading and rejects with 413 as soon as the declared
// or the received size goes over the limit.
export function readBody(req: IncomingMessage, limit: number = MAX_BODY_BYTES): Promise<string> {
  const declared = Number(req.headers['content-length'])
  if (declared > limit) return Promise.reject(payloadTooLarge())

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let received = 0

    const onData = (chunk: Buffer) => {
      received += chunk.length
      if (received > limit) {
        req.off('data', onData)
        reject(payloadTooLarge())
        return
      }
      chunks.push(chunk)
    }

    req.on('data', onData)
    req.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.once('error', reject)
    req.once('close', () => reject(new Error('The request closed before its body was complete.')))
  })
}
