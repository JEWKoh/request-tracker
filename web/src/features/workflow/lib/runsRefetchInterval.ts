import { backoff } from '../../realtime'
import type { Run } from '../api/schemas'

export const POLL_MS = 2000
// How long web keeps asking for the run of a request that has none. A new request's run only
// appears after history has delivered the event to workflow.
export const WAIT_FOR_RUN_MS = 30_000

type Input = {
  status: 'pending' | 'error' | 'success'
  // Fetches that failed one after the other. 0 after a fetch has succeeded.
  failureCount: number
  runs: readonly Run[]
  requestIds: readonly string[]
  // When each request that has no run was first seen. A request that is missing counts as seen now.
  firstSeen: ReadonlyMap<string, number>
  now: number
  random: () => number
}

// The time in ms until the runs are fetched again, or false to stop polling.
export function runsRefetchInterval({ status, failureCount, runs, requestIds, firstSeen, now, random }: Input): number | false {
  if (status === 'error') return backoff(Math.max(0, failureCount - 1), random)

  if (runs.some((run) => run.status === 'pending' || run.status === 'running')) return POLL_MS

  const withRun = new Set(runs.map((run) => run.requestId))
  const stillWaiting = requestIds.some((id) => !withRun.has(id) && now - (firstSeen.get(id) ?? now) < WAIT_FOR_RUN_MS)
  return stillWaiting ? POLL_MS : false
}

// Keeps `firstSeen` to the requests that have no run: adds new ones with `now`, and drops the others.
// This is polling bookkeeping and not server data.
export function trackFirstSeen(firstSeen: Map<string, number>, runs: readonly Run[], requestIds: readonly string[], now: number): void {
  const withRun = new Set(runs.map((run) => run.requestId))
  const waiting = new Set(requestIds.filter((id) => !withRun.has(id)))
  for (const id of firstSeen.keys()) if (!waiting.has(id)) firstSeen.delete(id)
  for (const id of waiting) if (!firstSeen.has(id)) firstSeen.set(id, now)
}
