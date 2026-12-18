import { queryOptions, useQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { useRequests } from '../../requests'
import type { RunsClient } from '../api/RunsClient'
import { useRunsClient } from '../api/RunsClientProvider'
import { runsRefetchInterval, trackFirstSeen } from '../lib/runsRefetchInterval'

export const runsQueryKey = ['runs'] as const

// The query that every reader of the runs shares. It never retries on its own: a failed fetch is
// retried by the refetch interval in useRuns, which waits longer after each failure.
export function runsQuery(client: RunsClient) {
  return queryOptions({ queryKey: runsQueryKey, queryFn: () => client.listRuns(), retry: false })
}

// Fetches the runs and keeps them fresh: every 2 s while a run is unfinished or a request has no run
// yet (for up to 30 s), and with a growing wait while fetches fail. Mount it once, in RunStatusNotice.
// Components that only show a run read the same query with useRunForRequest.
export function useRuns({ random = Math.random }: { random?: () => number } = {}) {
  const client = useRunsClient()
  const { data: requests } = useRequests()
  // A new list on each render. A change to it makes TanStack Query work out the interval again.
  const requestIds = requests?.requests.map((request) => request.id) ?? []
  // Polling bookkeeping, not server data.
  const firstSeen = useRef(new Map<string, number>())
  const errorsBeforeLastSuccess = useRef(0)
  const jitter = useRef<{ failures: number; value: number } | null>(null)

  return useQuery({
    ...runsQuery(client),
    refetchInterval: (query) => {
      const now = Date.now()
      const runs = query.state.data ?? []
      // The query counts every error it has had. The fetches that failed in a row are the errors since the last success.
      if (query.state.status === 'success') errorsBeforeLastSuccess.current = query.state.errorUpdateCount
      const failureCount = query.state.errorUpdateCount - errorsBeforeLastSuccess.current
      // The same random value for the same number of failures, so that a render during the wait
      // does not move the time of the next fetch.
      const random_ = () => {
        if (jitter.current?.failures !== failureCount) jitter.current = { failures: failureCount, value: random() }
        return jitter.current.value
      }
      trackFirstSeen(firstSeen.current, runs, requestIds, now)
      return runsRefetchInterval({
        status: query.state.status,
        failureCount,
        runs,
        requestIds,
        firstSeen: firstSeen.current,
        now,
        random: random_,
      })
    },
  })
}
