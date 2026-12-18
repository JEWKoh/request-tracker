const MAX_DELAY_MS = 30_000
const BASE_DELAY_MS = 1000

// The wait before reconnect attempt number `attempt`, counting from 0. The cap doubles each
// attempt up to 30 s. The wait is between half the cap and the cap, so that many windows
// that lost the connection together do not all come back at the same moment.
export function backoff(attempt: number, random: () => number): number {
  const cap = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt)
  return cap * (0.5 + random() * 0.5)
}
