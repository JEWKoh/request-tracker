import { describe, expect, it } from 'vitest'
import type { TrackerClient } from '../api/TrackerClient'

// One suite for every TrackerClient implementation. Each test gets a fresh client.
export function runTrackerClientContract(name: string, makeClient: () => TrackerClient): void {
  describe(`TrackerClient contract: ${name}`, () => {
    it('T-1.54 listRequests returns no requests and lastSeq 0 when empty', async () => {
      const client = makeClient()
      expect(await client.listRequests()).toEqual({ requests: [], lastSeq: 0 })
    })
  })
}
