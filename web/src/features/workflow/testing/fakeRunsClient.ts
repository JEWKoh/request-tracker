import { vi, type Mock } from 'vitest'
import type { RunsClient } from '../api/RunsClient'
import type { Run } from '../api/schemas'

export type FakeRunsClient = { listRuns: Mock<() => Promise<Run[]>> }

// A RunsClient that answers each listRuns call with the next response. A response is a list of runs, or an
// error to reject with. The last response repeats once the others are used.
export function fakeRunsClient(...responses: Array<Run[] | Error>): RunsClient & FakeRunsClient {
  let calls = 0
  const listRuns = vi.fn(async () => {
    const response = responses[Math.min(calls++, responses.length - 1)] ?? []
    if (response instanceof Error) throw response
    return [...response]
  })
  return { listRuns }
}
