import { describe, expect, it } from 'vitest'
import type { RunsClient } from '../api/RunsClient'
import { runListSchema } from '../api/schemas'

const REQUEST_ONE = '00000000-0000-4000-8000-000000000001'
const REQUEST_TWO = '00000000-0000-4000-8000-000000000002'

// What the contract needs from an implementation: the client, and a way to make it hold one more run
// for a request. A new run is pending with no attempts.
export type RunsHarness = { client: RunsClient; addRun(requestId: string): Promise<void> }

// One suite for every RunsClient implementation. Each test gets a fresh harness.
export function runsClientContract(id: 'T-3.106' | 'T-3.115', name: string, makeHarness: () => RunsHarness): void {
  describe(`RunsClient contract: ${name}`, () => {
    it(`${id} listRuns returns no runs when there are none`, async () => {
      const { client } = makeHarness()

      expect(await client.listRuns()).toEqual([])
    })

    it(`${id} listRuns returns a pending run with no attempts that passes the run schema`, async () => {
      const { client, addRun } = makeHarness()
      await addRun(REQUEST_ONE)

      const runs = await client.listRuns()

      expect(runListSchema.safeParse(runs).success).toBe(true)
      expect(runs).toHaveLength(1)
      expect(runs[0]).toMatchObject({ requestId: REQUEST_ONE, status: 'pending', attempts: 0 })
    })

    it(`${id} listRuns returns the runs in the order they were created`, async () => {
      const { client, addRun } = makeHarness()
      await addRun(REQUEST_TWO)
      await addRun(REQUEST_ONE)

      const runs = await client.listRuns()

      expect(runs.map((run) => run.requestId)).toEqual([REQUEST_TWO, REQUEST_ONE])
    })

    it(`${id} listRuns returns a new list each time, so changing a result changes nothing`, async () => {
      const { client, addRun } = makeHarness()
      await addRun(REQUEST_ONE)

      const first = await client.listRuns()
      first.pop()

      expect(await client.listRuns()).toHaveLength(1)
    })
  })
}
