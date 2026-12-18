import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannel } from '../testing/channel'
import { created, REQUEST_A, REQUEST_B, updated } from '../testing/events'
import { storageThatFailsToSave, unavailableStorage } from '../testing/storage'
import { runTrackerClientContract } from '../testing/trackerClientContract'
import { DemoClient, DEMO_EVENTS_KEY, DEMO_STORAGE_PREFIX } from './DemoClient'
import { TrackerError } from './TrackerClient'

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

runTrackerClientContract('DemoClient with a channel', () => {
  localStorage.clear()
  return new DemoClient(localStorage, new FakeChannel())
})

describe('DemoClient with several tabs', () => {
  const savedEvents = () => JSON.parse(localStorage.getItem(DEMO_EVENTS_KEY) ?? '[]') as { seq: number; type: string }[]

  it('T-2.64 keeps both changes, with seq 1 and 2, when tab A creates and then tab B creates', async () => {
    const tabA = new DemoClient(localStorage)
    const tabB = new DemoClient(localStorage)

    const first = await tabA.createRequest({ title: 'From A', actor: 'Alice' })
    const second = await tabB.createRequest({ title: 'From B', actor: 'Bob' })

    expect([first.seq, second.seq]).toEqual([1, 2])
    expect(savedEvents().map((event) => event.seq)).toEqual([1, 2])
    expect((await new DemoClient(localStorage).listRequests()).requests.map((request) => request.title)).toEqual(['From A', 'From B'])
  })

  it('T-2.64 keeps an edit from tab A and a create from tab B, and lets each tab edit the other\'s request', async () => {
    localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify([created(1, REQUEST_A, 'Fix login')]))
    const tabA = new DemoClient(localStorage)
    const tabB = new DemoClient(localStorage)

    await tabA.updateRequest(REQUEST_A, { actor: 'Alice', changes: { priority: 'high' } })
    const fromB = await tabB.createRequest({ title: 'From B', actor: 'Bob' })
    await tabA.updateRequest(fromB.requestId, { actor: 'Alice', changes: { status: 'done' } })

    expect(savedEvents().map((event) => event.seq)).toEqual([1, 2, 3, 4])
    const { requests } = await tabB.listRequests()
    expect(requests).toMatchObject([{ id: REQUEST_A, priority: 'high' }, { id: fromB.requestId, status: 'done' }])
  })

  it('T-2.64 keeps seq contiguous when two tabs write one after the other many times', async () => {
    const tabs = [new DemoClient(localStorage), new DemoClient(localStorage), new DemoClient(localStorage)]

    for (let round = 0; round < 4; round++) {
      for (const [index, tab] of tabs.entries()) await tab.createRequest({ title: `R${round}-${index}`, actor: 'Alice' })
    }

    expect(savedEvents().map((event) => event.seq)).toEqual(Array.from({ length: 12 }, (_, index) => index + 1))
  })

  it('T-2.65 shows tab B a change that tab A saved, when B lists requests and events', async () => {
    const tabA = new DemoClient(localStorage)
    const tabB = new DemoClient(localStorage)
    const { requestId } = await tabA.createRequest({ title: 'Fix login', actor: 'Alice' })
    await tabA.updateRequest(requestId, { actor: 'Alice', changes: { priority: 'high' } })

    expect(await tabB.listRequests()).toEqual(await tabA.listRequests())
    expect((await tabB.listEvents(requestId)).map((event) => event.seq)).toEqual([1, 2])
  })

  it('T-2.65 undoes a change that another tab saved', async () => {
    const tabA = new DemoClient(localStorage)
    const tabB = new DemoClient(localStorage)
    const { requestId } = await tabA.createRequest({ title: 'Fix login', actor: 'Alice' })
    await tabA.updateRequest(requestId, { actor: 'Alice', changes: { priority: 'high' } })

    const undone = await tabB.undo(requestId, { actor: 'Bob' })

    expect(undone.seq).toBe(3)
    expect((await tabA.listRequests()).requests[0]).toMatchObject({ priority: 'normal' })
  })

  it('T-2.66 posts each saved event on the channel as a JSON string, for a create, an update and an undo', async () => {
    const channel = new FakeChannel()
    const client = new DemoClient(localStorage, channel)

    const createdEvent = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    const updatedEvent = await client.updateRequest(createdEvent.requestId, { actor: 'Bob', changes: { priority: 'high' } })
    const undoneEvent = await client.undo(createdEvent.requestId, { actor: 'Alice' })

    expect(channel.posted).toEqual([JSON.stringify(createdEvent), JSON.stringify(updatedEvent), JSON.stringify(undoneEvent)])
    expect(channel.posted.every((message) => typeof message === 'string')).toBe(true)
  })

  it('T-2.66 posts nothing when the save fails, or when the change itself is rejected', async () => {
    const channel = new FakeChannel()
    const failing = new DemoClient(storageThatFailsToSave(localStorage), channel)
    await failing.createRequest({ title: 'Fix login', actor: 'Alice' })
    const working = new DemoClient(localStorage, channel)
    await working.createRequest({ title: '   ', actor: 'Alice' }).catch(() => undefined)
    await working.undo('00000000-0000-4000-8000-0000000000ff', { actor: 'Alice' }).catch(() => undefined)

    expect(channel.posted).toEqual([])
  })

  it('T-2.66 posts nothing when storage is unavailable from the start', async () => {
    const channel = new FakeChannel()

    await new DemoClient(unavailableStorage(), channel).createRequest({ title: 'Fix login', actor: 'Alice' })

    expect(channel.posted).toEqual([])
  })

  it('T-2.66 still saves and returns the event when posting on the channel throws', async () => {
    const channel = new FakeChannel()
    channel.postMessage = () => {
      throw new DOMException('The channel is closed', 'InvalidStateError')
    }
    const client = new DemoClient(localStorage, channel)

    const event = await client.createRequest({ title: 'Fix login', actor: 'Alice' })

    expect(event.seq).toBe(1)
    expect(savedEvents()).toHaveLength(1)
    expect(client.saveFailed).toBe(false)
  })

  it('T-2.66 works without a channel', async () => {
    const event = await new DemoClient(localStorage, undefined).createRequest({ title: 'Fix login', actor: 'Alice' })

    expect(event.seq).toBe(1)
  })

  it('T-2.67 keeps the in-memory log and saves it with the change when the saved log becomes invalid mid-session', async () => {
    const client = new DemoClient(localStorage)
    const { requestId } = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    localStorage.setItem(DEMO_EVENTS_KEY, '{"not":"events"}')

    expect((await client.listRequests()).requests).toHaveLength(1)
    await client.updateRequest(requestId, { actor: 'Bob', changes: { priority: 'high' } })

    expect(savedEvents().map((event) => event.seq)).toEqual([1, 2])
    expect(client.resetOnLoad).toBe(false)
  })

  it.each([
    ['is removed', null],
    ['has a gap in seq', JSON.stringify([created(1, REQUEST_A, 'A'), updated(3, REQUEST_A, { status: 'done' })])],
    ['is not JSON', 'not json {'],
  ])('T-2.67 keeps the in-memory log when the saved log %s mid-session', async (_name, stored) => {
    const client = new DemoClient(localStorage)
    await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    if (stored === null) localStorage.removeItem(DEMO_EVENTS_KEY)
    else localStorage.setItem(DEMO_EVENTS_KEY, stored)

    const { requests } = await client.listRequests()

    expect(requests.map((request) => request.title)).toEqual(['Fix login'])
  })

  it('T-2.67 keeps the in-memory log when reading storage starts to throw mid-session', async () => {
    const client = new DemoClient(localStorage)
    await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage is not available', 'SecurityError')
    })

    const { requests } = await client.listRequests()
    getItem.mockRestore()

    expect(requests).toHaveLength(1)
  })

  it('T-2.64 does not drop changes that could not be saved when a later read finds an older saved log', async () => {
    const client = new DemoClient(storageThatFailsToSave(localStorage))
    await client.createRequest({ title: 'Kept in memory', actor: 'Alice' })

    expect((await client.listRequests()).requests.map((request) => request.title)).toEqual(['Kept in memory'])
  })

  it('T-2.77 keeps the in-memory log when the saved log has the same number of events but different content', async () => {
    const client = new DemoClient(localStorage)
    await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify([created(1, REQUEST_B, 'Add export')]))

    const { requests } = await client.listRequests()

    expect(requests.map((request) => request.title)).toEqual(['Fix login'])
  })
})

describe('DemoClient onCreated', () => {
  it('T-3.109 calls each listener with the request id and priority after createRequest', async () => {
    const client = new DemoClient(localStorage)
    const first = vi.fn()
    const second = vi.fn()
    client.onCreated(first)
    client.onCreated(second)

    const event = await client.createRequest({ title: 'Fix login', priority: 'high', actor: 'Alice' })

    expect(first).toHaveBeenCalledTimes(1)
    expect(first).toHaveBeenCalledWith({ requestId: event.requestId, priority: 'high' })
    expect(second).toHaveBeenCalledWith({ requestId: event.requestId, priority: 'high' })
  })

  it('T-3.109 reports the default priority "normal" when none was chosen', async () => {
    const client = new DemoClient(localStorage)
    const listener = vi.fn()
    client.onCreated(listener)

    const event = await client.createRequest({ title: 'Fix login', actor: 'Alice' })

    expect(listener).toHaveBeenCalledWith({ requestId: event.requestId, priority: 'normal' })
  })

  it('T-3.109 does not call a listener for an update, an undo or a create that failed', async () => {
    const client = new DemoClient(localStorage)
    const { requestId } = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    const listener = vi.fn()
    client.onCreated(listener)

    await client.updateRequest(requestId, { actor: 'Bob', changes: { priority: 'high' } })
    await client.undo(requestId, { actor: 'Alice' })
    await client.createRequest({ title: '   ', actor: 'Alice' }).catch(() => undefined)

    expect(listener).not.toHaveBeenCalled()
  })

  it('T-3.109 still calls listeners when the new request could not be saved', async () => {
    const client = new DemoClient(storageThatFailsToSave(localStorage))
    const listener = vi.fn()
    client.onCreated(listener)

    const event = await client.createRequest({ title: 'Fix login', priority: 'high', actor: 'Alice' })

    expect(client.saveFailed).toBe(true)
    expect(listener).toHaveBeenCalledWith({ requestId: event.requestId, priority: 'high' })
  })

  it('T-3.109 does not call a listener after it unsubscribes', async () => {
    const client = new DemoClient(localStorage)
    const listener = vi.fn()
    const unsubscribe = client.onCreated(listener)
    unsubscribe()

    await client.createRequest({ title: 'Fix login', actor: 'Alice' })

    expect(listener).not.toHaveBeenCalled()
  })
})

describe('DemoClient assignOnCall', () => {
  it('T-3.110 saves the assignment by workflow to storage and posts it on the channel, and resolves "assigned"', async () => {
    const channel = new FakeChannel()
    const client = new DemoClient(localStorage, channel)
    const { requestId } = await client.createRequest({ title: 'Fix login', priority: 'high', actor: 'Alice' })
    channel.posted.length = 0

    const result = await client.assignOnCall(requestId)

    expect(result).toBe('assigned')
    const stored = await new DemoClient(localStorage).listEvents(requestId)
    expect(stored.map((event) => event.seq)).toEqual([1, 2])
    expect(stored[1]).toMatchObject({ type: 'request.updated', actor: 'workflow', changes: { assignee: 'on-call' } })
    expect(channel.posted.map((message) => JSON.parse(String(message)))).toEqual([stored[1]])
    expect((await client.listRequests()).requests[0].assignee).toBe('on-call')
  })

  it('T-3.110 resolves "nothing_to_do" and saves and posts nothing for a request that is not high priority', async () => {
    const channel = new FakeChannel()
    const client = new DemoClient(localStorage, channel)
    const { requestId } = await client.createRequest({ title: 'Fix login', actor: 'Alice' })
    channel.posted.length = 0

    expect(await client.assignOnCall(requestId)).toBe('nothing_to_do')

    expect(channel.posted).toEqual([])
    expect((await client.listEvents(requestId)).map((event) => event.seq)).toEqual([1])
  })

  it('T-3.110 resolves "nothing_to_do" when the request was assigned first, so the assignee stays', async () => {
    const client = new DemoClient(localStorage)
    const { requestId } = await client.createRequest({ title: 'Fix login', priority: 'high', actor: 'Alice' })
    await client.updateRequest(requestId, { actor: 'Bob', changes: { assignee: 'Bob' } })

    expect(await client.assignOnCall(requestId)).toBe('nothing_to_do')

    expect((await client.listRequests()).requests[0].assignee).toBe('Bob')
  })

  it('T-3.110 rejects with a not_found TrackerError for an unknown request', async () => {
    const client = new DemoClient(localStorage)

    const error = await client.assignOnCall(REQUEST_A).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TrackerError)
    expect(error).toMatchObject({ kind: 'api', status: 404, code: 'not_found' })
  })

  it('T-3.110 reads the request another tab saved, before it decides', async () => {
    const client = new DemoClient(localStorage)
    const otherTab = new DemoClient(localStorage)
    const { requestId } = await otherTab.createRequest({ title: 'Fix login', priority: 'high', actor: 'Bob' })

    expect(await client.assignOnCall(requestId)).toBe('assigned')

    expect((await otherTab.listRequests()).requests[0].assignee).toBe('on-call')
  })

  it('T-3.110 keeps the assignment in memory when the browser cannot save it', async () => {
    const client = new DemoClient(storageThatFailsToSave(localStorage))
    const { requestId } = await client.createRequest({ title: 'Fix login', priority: 'high', actor: 'Alice' })

    expect(await client.assignOnCall(requestId)).toBe('assigned')

    expect((await client.listRequests()).requests[0].assignee).toBe('on-call')
    expect((await client.listEvents(requestId)).map((event) => event.actor)).toEqual(['Alice', 'workflow'])
  })
})
