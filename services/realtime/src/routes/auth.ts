import { createHash, timingSafeEqual } from 'node:crypto'

const SCHEME = 'Bearer '

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

// True only for the exact header `Bearer <token>`. Both tokens are hashed first, so the digests
// have the same length and the comparison takes the same time for any input.
export function isAuthorized(header: string | undefined, token: string): boolean {
  if (!token || !header?.startsWith(SCHEME)) return false
  const presented = header.slice(SCHEME.length)
  if (!presented) return false
  return timingSafeEqual(digest(presented), digest(token))
}
