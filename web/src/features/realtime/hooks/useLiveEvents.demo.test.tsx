import { act, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { eventsQueryKey } from '../../history'
import { DemoClient, DEMO_EVENTS_KEY } from '../../requests/api/DemoClient'
import { requestsQueryKey, useRequests } from '../../requests'
import type { ListRequestsResponse } from '../../requests/api/schemas'
import { created, fakeChannelPair, REQUEST_A, REQUEST_B, updated } from '../../requests/testing'
import { BroadcastChannelSource } from '../api/BroadcastChannelSource'
import { renderLiveHook } from '../testing'
import { useLiveEvents } from './useLiveEvents'

// Demo mode: this tab (the hook) and another tab (the sender), linked by a channel pair.
// The other tab saves to the shared localStorage and posts what it saved.
async function setup() {
  localStorage.clear()
  localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify([created(1, REQUEST_A, 'Fix login'), created(2, REQUEST_B, 'Add export')]))
  const [otherChannel, thisChannel] = fakeChannelPair()
  const thisTab = new DemoClient(localStorage, thisChannel)
  const otherTab = new DemoClient(localStorage, otherChannel)
  const listRequests = vi.spyOn(thisTab, 'listRequests')
  const view = renderLiveHook(
    () => {
      useRequests()
      return useLiveEvents()
    },
    thisTab,
    new BroadcastChannelSource(thisChannel),
  )
  const cached = () => view.queryClient.getQueryData<ListRequestsResponse>(requestsQueryKey)
  await waitFor(() => expect(cached()?.lastSeq).toBe(2))
  listRequests.mockClear()
  // Lets the channel deliver what was posted.
  const delivered = () => act(async () => { await Promise.resolve() })
  return { ...view, thisTab, otherTab, otherChannel, listRequests, cached, delivered }
}

describe('useLiveEvents in demo mode', () => {
  it('T-2.69 applies the next event that arrives on the channel, as T-2.49 does for the WebSocket', async () => {
    const { otherTab, cached, queryClient, listRequests, delivered } = await setup()
    queryClient.setQueryData(eventsQueryKey(REQUEST_A), [])

    await otherTab.updateRequest(REQUEST_A, { actor: 'Bob', changes: { priority: 'high' } })
    await delivered()

    expect(cached()?.lastSeq).toBe(3)
    expect(cached()?.requests.find((request) => request.id === REQUEST_A)?.priority).toBe('high')
    expect(queryClient.getQueryState(eventsQueryKey(REQUEST_A))?.isInvalidated).toBe(true)
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('T-2.69 ignores a duplicate on the channel, as T-2.52 does for the WebSocket', async () => {
    const { otherChannel, otherTab, cached, listRequests, delivered } = await setup()
    const event = await otherTab.updateRequest(REQUEST_A, { actor: 'Bob', changes: { priority: 'high' } })
    await delivered()
    const before = cached()

    otherChannel.postMessage(JSON.stringify(event))
    await delivered()

    expect(cached()).toBe(before)
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('T-2.69 refetches from the demo storage when an event on the channel leaves a gap, as T-2.50 does', async () => {
    const { otherTab, otherChannel, cached, listRequests, delivered } = await setup()
    await otherTab.updateRequest(REQUEST_A, { actor: 'Bob', changes: { priority: 'high' } })
    const second = await otherTab.updateRequest(REQUEST_B, { actor: 'Bob', changes: { status: 'done' } })
    // Only the second event is posted again, as if the first message was missed.
    otherChannel.posted.length = 0
    otherChannel.postMessage(JSON.stringify(second))
    await delivered()

    await waitFor(() => expect(cached()?.lastSeq).toBe(4))
    expect(listRequests).toHaveBeenCalledTimes(1)
    expect(cached()?.requests.map((request) => [request.priority, request.status])).toEqual([
      ['high', 'open'],
      ['normal', 'done'],
    ])
  })

  it.each([
    ['not JSON', 'not json {'],
    ['not a string', { seq: 3 }],
    ['an event with an unknown field', { ...updated(3, REQUEST_A, { status: 'done' }), extra: true }],
  ])('T-2.69 ignores data that is %s on the channel, as T-2.52 does', async (_name, data) => {
    const { otherChannel, cached, listRequests, delivered } = await setup()
    const before = cached()

    otherChannel.postMessage(data)
    otherChannel.postMessage(typeof data === 'string' ? data : JSON.stringify(data))
    await delivered()

    expect(cached()).toBe(before)
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('T-2.69 reads the tab\'s own list through the same path, so a later change from the other tab still applies', async () => {
    const { otherTab, cached, delivered } = await setup()

    await otherTab.createRequest({ title: 'Third', actor: 'Alice' })
    await delivered()
    await otherTab.updateRequest(REQUEST_A, { actor: 'Alice', changes: { assignee: 'on-call' } })
    await delivered()

    expect(cached()?.lastSeq).toBe(4)
    expect(cached()?.requests.map((request) => request.title)).toEqual(['Fix login', 'Add export', 'Third'])
  })
})
