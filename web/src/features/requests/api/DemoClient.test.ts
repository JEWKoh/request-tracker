import { beforeEach, describe, expect, it, vi } from 'vitest'
import { created, REQUEST_A, REQUEST_B, updated } from '../testing/events'
import { storageThatFailsToSave, unavailableStorage } from '../testing/storage'
import { runTrackerClientContract } from '../testing/trackerClientContract'
import { DemoClient, DEMO_EVENTS_KEY, DEMO_STORAGE_PREFIX } from './DemoClient'

beforeEach(() => {
  localStorage.clear()
})

runTrackerClientContract('DemoClient', () => {
  localStorage.clear()
  return new DemoClient(localStorage)
})

describe('DemoClient', () => {
  it('T-1.89 shows the same requests and events to a new DemoClient on the same storage', async () => {
    const first = new DemoClient(localStorage)
    const { requestId } = await first.createRequest({ title: 'Fix login', actor: 'Alice' })
    await first.updateRequest(requestId, { actor: 'Bob', changes: { priority: 'high' } })
    await first.undo(requestId, { actor: 'Alice' })

    const second = new DemoClient(localStorage)

    expect(await second.listRequests()).toEqual(await first.listRequests())
    expect(await second.listEvents(requestId)).toEqual(await first.listEvents(requestId))
    expect((await second.listEvents(requestId)).map((event) => event.seq)).toEqual([1, 2, 3])
    expect(second.resetOnLoad).toBe(false)
  })

  describe.each([
    ['is not JSON', 'not json {'],
    ['fails the event schema', JSON.stringify([{ id: 'x', seq: 1 }])],
    ['is not an array', JSON.stringify({ events: [] })],
    ['has an unknown field on an event', JSON.stringify([{ ...created(1, REQUEST_A, 'Fix login'), extra: true }])],
    ['has seq values 1, 2, 4', JSON.stringify([created(1, REQUEST_A, 'A'), updated(2, REQUEST_A, { status: 'done' }), updated(4, REQUEST_A, { priority: 'low' })])],
    ['has seq values that do not start at 1', JSON.stringify([created(2, REQUEST_A, 'A')])],
    ['has an event for a request that was never created', JSON.stringify([created(1, REQUEST_A, 'A'), updated(2, REQUEST_B, { status: 'done' })])],
  ])('when the stored value %s', (_name, stored) => {
    it('T-1.90 T-1.91 removes only the demo keys, starts empty and sets resetOnLoad', async () => {
      localStorage.setItem(DEMO_EVENTS_KEY, stored)
      localStorage.setItem(`${DEMO_STORAGE_PREFIX}other`, 'x')
      localStorage.setItem('unrelated', 'keep')

      const client = new DemoClient(localStorage)

      expect(client.resetOnLoad).toBe(true)
      expect(await client.listRequests()).toEqual({ requests: [], lastSeq: 0 })
      expect(localStorage.getItem(DEMO_EVENTS_KEY)).toBeNull()
      expect(localStorage.getItem(`${DEMO_STORAGE_PREFIX}other`)).toBeNull()
      expect(localStorage.getItem('unrelated')).toBe('keep')
    })
  })

  it('T-1.90 keeps valid stored data and leaves resetOnLoad false', async () => {
    localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify([created(1, REQUEST_A, 'Fix login')]))

    const client = new DemoClient(localStorage)

    expect(client.resetOnLoad).toBe(false)
    expect((await client.listRequests()).requests).toHaveLength(1)
  })

  it('T-1.92 starts empty with resetOnLoad false when storage access throws, and operations still work', async () => {
    const client = new DemoClient(unavailableStorage())

    expect(client.resetOnLoad).toBe(false)
    expect(await client.listRequests()).toEqual({ requests: [], lastSeq: 0 })

    const { requestId } = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    expect((await client.listRequests()).requests).toMatchObject([{ id: requestId, title: 'Fix login' }])
  })

  it('T-1.92 starts empty when there is no storage object at all', async () => {
    const client = new DemoClient(undefined)

    expect(client.resetOnLoad).toBe(false)
    expect(await client.listRequests()).toEqual({ requests: [], lastSeq: 0 })
  })

  it('T-1.97 keeps working in memory when every save throws, and calls onSaveFailed listeners once, after the first failure only', async () => {
    localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify([created(1, REQUEST_A, 'Fix login')]))
    const client = new DemoClient(storageThatFailsToSave(localStorage))
    const listener = vi.fn()
    client.onSaveFailed(listener)
    expect(client.saveFailed).toBe(false)

    await client.updateRequest(REQUEST_A, { actor: 'Alice', changes: { priority: 'high' } })

    expect(listener).toHaveBeenCalledTimes(1)
    expect(client.saveFailed).toBe(true)

    await client.updateRequest(REQUEST_A, { actor: 'Bob', changes: { status: 'done' } })

    expect(listener).toHaveBeenCalledTimes(1)
    expect((await client.listRequests()).requests[0]).toMatchObject({ priority: 'high', status: 'done' })
    expect((await client.listEvents(REQUEST_A)).map((event) => event.seq)).toEqual([1, 2, 3])
  })

  it('T-1.97 does not call a listener again after it unsubscribes, and a failed operation does not count as a failed save', async () => {
    const client = new DemoClient(storageThatFailsToSave(localStorage))
    const listener = vi.fn()
    const unsubscribe = client.onSaveFailed(listener)

    await client.createRequest({ title: '   ', actor: 'Alice' }).catch(() => undefined)
    expect(listener).not.toHaveBeenCalled()

    unsubscribe()
    await client.createRequest({ title: 'Fix login', actor: 'Alice' })

    expect(listener).not.toHaveBeenCalled()
  })

  it('T-1.99 starts empty, works in memory and calls onSaveFailed listeners once, on the first change only, when storage is unavailable from the start', async () => {
    const client = new DemoClient(unavailableStorage())
    const listener = vi.fn()
    client.onSaveFailed(listener)
    expect(await client.listRequests()).toEqual({ requests: [], lastSeq: 0 })
    expect(listener).not.toHaveBeenCalled()

    const first = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    expect(listener).toHaveBeenCalledTimes(1)

    const second = await client.createRequest({ title: 'Add export', actor: 'Bob' })

    expect(listener).toHaveBeenCalledTimes(1)
    expect((await client.listRequests()).requests.map((request) => request.id)).toEqual([first.requestId, second.requestId])
  })
})
