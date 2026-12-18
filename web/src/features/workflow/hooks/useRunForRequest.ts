import { useQuery } from '@tanstack/react-query'
import { useRunsClient } from '../api/RunsClientProvider'
import type { Run } from '../api/schemas'
import { runsQuery } from './useRuns'

// The run of one request, or undefined when it has none or the last fetch of the runs failed.
// The query is disabled, so this only reads the runs that useRuns fetched and never fetches itself.
// Any number of requests can show their run status without adding fetches.
export function useRunForRequest(requestId: string): Run | undefined {
  const { data, isError } = useQuery({
    ...runsQuery(useRunsClient()),
    enabled: false,
    select: (runs) => runs.filter((run) => run.requestId === requestId).at(-1),
  })
  return isError ? undefined : data
}
