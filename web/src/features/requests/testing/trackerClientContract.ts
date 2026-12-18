import { describe, expect, it } from 'vitest'
import { TrackerError, type TrackerClient } from '../api/TrackerClient'

const UNKNOWN_ID = '00000000-0000-4000-8000-0000000000ff'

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

    it('T-1.68 updateRequest returns an updated event, and throws api 404 for an unknown id and api 400 for a no-op', async () => {
      const client = makeClient()
      const { requestId } = await client.createRequest({ title: 'Fix login', actor: 'Alice' })

      const event = await client.updateRequest(requestId, { actor: 'Bob', changes: { priority: 'high' } })

      expect(event).toMatchObject({ type: 'request.updated', seq: 2, actor: 'Bob', requestId, changes: { priority: 'high' } })
      expect((await client.listRequests()).requests[0]).toMatchObject({ id: requestId, priority: 'high' })

      const unknown = await client
        .updateRequest(UNKNOWN_ID, { actor: 'Bob', changes: { priority: 'low' } })
        .catch((e: unknown) => e)
      expect(unknown).toBeInstanceOf(TrackerError)
      expect(unknown).toMatchObject({ kind: 'api', status: 404, code: 'not_found' })

      const noOp = await client
        .updateRequest(requestId, { actor: 'Bob', changes: { title: 'Fix login' } })
        .catch((e: unknown) => e)
      expect(noOp).toBeInstanceOf(TrackerError)
      expect(noOp).toMatchObject({ kind: 'api', status: 400, code: 'invalid_request' })
    })

    it('T-1.75 listEvents returns the events in seq order after a create and an update, and throws api 404 for an unknown id', async () => {
      const client = makeClient()
      const { requestId } = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
      await client.updateRequest(requestId, { actor: 'Bob', changes: { priority: 'high' } })

      const events = await client.listEvents(requestId)

      expect(events.map((event) => [event.seq, event.type, event.actor])).toEqual([
        [1, 'request.created', 'Alice'],
        [2, 'request.updated', 'Bob'],
      ])

      const unknown = await client.listEvents(UNKNOWN_ID).catch((e: unknown) => e)
      expect(unknown).toBeInstanceOf(TrackerError)
      expect(unknown).toMatchObject({ kind: 'api', status: 404, code: 'not_found' })
    })

    it('T-1.81 undo reverses two updates in order, then throws api 409 nothing_to_undo', async () => {
      const client = makeClient()
      const { requestId } = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
      const first = await client.updateRequest(requestId, { actor: 'Alice', changes: { priority: 'high' } })
      const second = await client.updateRequest(requestId, { actor: 'Bob', changes: { status: 'done' } })

      const firstUndo = await client.undo(requestId, { actor: 'Alice' })

      expect(firstUndo).toMatchObject({ type: 'request.undone', undoes: second.id, changes: { status: 'open' } })
      expect((await client.listRequests()).requests[0]).toMatchObject({ priority: 'high', status: 'open' })

      const secondUndo = await client.undo(requestId, { actor: 'Bob' })

      expect(secondUndo).toMatchObject({ type: 'request.undone', undoes: first.id, changes: { priority: 'normal' } })
      expect((await client.listRequests()).requests[0]).toMatchObject({ priority: 'normal', status: 'open' })

      const nothing = await client.undo(requestId, { actor: 'Alice' }).catch((e: unknown) => e)
      expect(nothing).toBeInstanceOf(TrackerError)
      expect(nothing).toMatchObject({ kind: 'api', status: 409, code: 'nothing_to_undo' })
    })
  })
}
