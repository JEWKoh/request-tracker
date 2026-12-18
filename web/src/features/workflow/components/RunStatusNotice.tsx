'use client'

import { RUNS_UNAVAILABLE_MESSAGE } from '../api/RunsClient'
import { useRuns } from '../hooks/useRuns'

// Shown once, above the list, while the runs cannot be fetched. It also keeps the runs fetched and polled.
export function RunStatusNotice() {
  const { isError } = useRuns()
  if (!isError) return null
  return <p>{RUNS_UNAVAILABLE_MESSAGE}</p>
}
