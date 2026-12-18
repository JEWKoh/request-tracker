import { describe, expect, it } from 'vitest'
import { TrackerError, type TrackerClient } from '../api/TrackerClient'

// One suite for every TrackerClient implementation. Each test gets a fresh client.
export function runTrackerClientContract(name: string, makeClient: () => TrackerClient): void {
  describe(`TrackerClient contract: ${name}`, () => {
    it('T-1.54 listRequests returns no requests and lastSeq 0 when empty', async () => {
      const client = makeClient()
      expect(await client.listRequests()).toEqual({ requests: [], lastSeq: 0 })
    })

    it('T-1.62 createRequest returns a created event with the defaults, and listRequests contains the request', async () => {
      const client = makeClient()

      const event = await client.createRequest({ title: 'Fix login', actor: 'Alice' })

      expect(event).toMatchObject({
        type: 'request.created',
        seq: 1,
        actor: 'Alice',
        changes: { title: 'Fix login', priority: 'normal', status: 'open', assignee: null },
      })
      expect(await client.listRequests()).toEqual({
        requests: [{ id: event.requestId, title: 'Fix login', priority: 'normal', status: 'open', assignee: null }],
        lastSeq: 1,
      })
    })

    it('T-1.63 createRequest throws api 400 invalid_request for a blank title', async () => {
      const client = makeClient()

      const error = await client.createRequest({ title: '   ', actor: 'Alice' }).catch((e: unknown) => e)

      expect(error).toBeInstanceOf(TrackerError)
      expect(error).toMatchObject({ kind: 'api', status: 400, code: 'invalid_request' })
    })
  })
}
