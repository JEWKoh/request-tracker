import type { Run } from '../api/schemas'

// Run builders for tests. Each run's id and event id are derived from n.

function uuid(prefix: string, n: number): string {
  return `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`
}

export function runId(n: number): string {
  return uuid('10000000', n)
}

export function run(n: number, requestId: string, status: Run['status'], attempts = status === 'pending' ? 0 : 1): Run {
  return { id: runId(n), eventId: uuid('20000000', n), requestId, status, attempts }
}
