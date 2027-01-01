import { act, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { eventsQueryKey } from '../../history'
import { HttpClient, useRequests, requestsQueryKey, type ListRequestsResponse } from '../../requests'
import { created, createEngine, deferred, fakeHistoryFetch, REQUEST_A, REQUEST_B, updated } from '../../requests/testing'
import { createFakeLiveSource, renderLiveHook } from '../testing'
import { useLiveEvents } from './useLiveEvents'

// A request list that holds events 1 to 4 on the server. The hook starts with applied seq 4.
async function setup() {
  const engine = createEngine({
    events: [
      created(1, REQUEST_A, 'Fix login'),
      created(2, REQUEST_B, 'Add export'),
      updated(3, REQUEST_A, { status: 'in_progress' }),
      updated(4, REQUEST_B, { priority: 'low' }),
    ],
  })
  const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
  const listRequests = vi.spyOn(client, 'listRequests')
  const live = createFakeLiveSource()
  const view = renderLiveHook(
    () => {
      useRequests()
      return useLiveEvents()
    },
    client,
    live.source,
  )
  const cached = () => view.queryClient.getQueryData<ListRequestsResponse>(requestsQueryKey)
  await waitFor(() => expect(cached()?.lastSeq).toBe(4))
  listRequests.mockClear()
  // Events the server holds that the browser has not heard about yet.
  const serverAdds = (changes: Parameters<typeof updated>[2], requestId = REQUEST_A) => {
    const outcome = engine.update(requestId, { actor: 'Bob', changes })
    if (!outcome.ok) throw new Error('setup failed')
    return outcome.value
  }
  return { ...view, engine, client, live, listRequests, cached, serverAdds }
}

const send = (live: ReturnType<typeof createFakeLiveSource>, data: unknown) => act(() => live.emit(data))

describe('useLiveEvents', () => {
  it('T-6.50 invalidates every events query with eventsQueryKey() when it refetches', async () => {
    const { live, queryClient } = await setup()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    act(() => live.open())

    expect(invalidate).toHaveBeenCalledWith({ queryKey: eventsQueryKey() })
  })

  it('T-2.49 applies the next event to the list cache, and invalidates that request\'s events query', async () => {
    const { live, cached, queryClient, listRequests, serverAdds } = await setup()
    queryClient.setQueryData(eventsQueryKey(REQUEST_A), [])
    const event = serverAdds({ priority: 'high' })

    send(live, JSON.stringify(event))

    expect(cached()?.lastSeq).toBe(5)
    expect(cached()?.requests.find((request) => request.id === REQUEST_A)?.priority).toBe('high')
    expect(queryClient.getQueryState(eventsQueryKey(REQUEST_A))?.isInvalidated).toBe(true)
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('T-2.49 does not invalidate the events query of another request', async () => {
    const { live, queryClient, serverAdds } = await setup()
    queryClient.setQueryData(eventsQueryKey(REQUEST_B), [])

    send(live, JSON.stringify(serverAdds({ priority: 'high' }, REQUEST_A)))

    expect(queryClient.getQueryState(eventsQueryKey(REQUEST_B))?.isInvalidated).toBe(false)
  })

  it('T-2.50 refetches the list when an event leaves a gap, and the cache holds the refetched list', async () => {
    const { live, cached, listRequests, serverAdds } = await setup()
    serverAdds({ priority: 'high' })
    const second = serverAdds({ status: 'done' })

    send(live, JSON.stringify(second))

    await waitFor(() => expect(cached()?.lastSeq).toBe(6))
    expect(listRequests).toHaveBeenCalledTimes(1)
    expect(cached()?.requests.find((request) => request.id === REQUEST_A)).toMatchObject({ priority: 'high', status: 'done' })
  })

  it('T-2.50 refetches the list and every events query when an event leaves a gap', async () => {
    const { live, queryClient, serverAdds } = await setup()
    queryClient.setQueryData(eventsQueryKey(REQUEST_B), [])
    serverAdds({ priority: 'high' })

    send(live, JSON.stringify(serverAdds({ status: 'done' })))

    expect(queryClient.getQueryState(eventsQueryKey(REQUEST_B))?.isInvalidated).toBe(true)
  })

  it('T-2.50 refetches instead of applying when the next event is for an unknown request', async () => {
    const { live, cached, listRequests, engine } = await setup()
    const unknown = '00000000-0000-4000-8000-0000000000ee'
    // The server did not know the request either, so the refetch returns lastSeq 4.
    expect(engine.list().lastSeq).toBe(4)

    send(live, JSON.stringify(updated(5, unknown, { status: 'done' })))

    await waitFor(() => expect(listRequests).toHaveBeenCalledTimes(1))
    expect(cached()?.requests.map((request) => request.id)).not.toContain(unknown)
  })

  it('T-2.51 refetches once for event 6 then 5, and ignores event 5 afterwards', async () => {
    const { live, cached, listRequests, serverAdds } = await setup()
    const five = serverAdds({ priority: 'high' })
    const six = serverAdds({ status: 'done' })

    send(live, JSON.stringify(six))
    await waitFor(() => expect(cached()?.lastSeq).toBe(6))
    const afterRefetch = cached()
    send(live, JSON.stringify(five))

    expect(listRequests).toHaveBeenCalledTimes(1)
    expect(cached()).toBe(afterRefetch)
  })

  it.each([
    ['invalid JSON', 'not json {'],
    ['a value that is not a string', { seq: 5 }],
    ['an event with an unknown field', { ...updated(5, REQUEST_A, { status: 'done' }), extra: true }],
  ])('T-2.52 leaves the cache alone and does not refetch for %s', async (_name, data) => {
    const { live, cached, listRequests } = await setup()
    const before = cached()

    send(live, typeof data === 'string' ? data : JSON.stringify(data))
    send(live, data)

    expect(cached()).toBe(before)
    expect(listRequests).not.toHaveBeenCalled()
  })

  it.each([[4], [3], [1]])('T-2.52 leaves the cache alone and does not refetch for a duplicate with seq %i', async (seq) => {
    const { live, cached, listRequests } = await setup()
    const before = cached()

    send(live, JSON.stringify(updated(seq, REQUEST_A, { status: 'done' })))

    expect(cached()).toBe(before)
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('T-2.52 does nothing when an event arrives before the list has loaded', () => {
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    const listRequests = vi.spyOn(client, 'listRequests')
    const live = createFakeLiveSource()
    const { queryClient } = renderLiveHook(() => useLiveEvents(), client, live.source)

    send(live, JSON.stringify(created(1, REQUEST_A, 'Fix login')))

    expect(queryClient.getQueryData(requestsQueryKey)).toBeUndefined()
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('T-2.49 stops listening when the component unmounts', async () => {
    const { live, unmount } = await setup()
    expect(live.isSubscribed()).toBe(true)

    unmount()

    expect(live.isSubscribed()).toBe(false)
  })

  it('T-2.59 refetches the list when the source opens, and the cache then holds the refetched lastSeq', async () => {
    const { live, cached, listRequests, serverAdds } = await setup()
    serverAdds({ priority: 'high' })

    act(() => live.open())

    await waitFor(() => expect(cached()?.lastSeq).toBe(5))
    expect(listRequests).toHaveBeenCalledTimes(1)
  })

  it('T-2.59 refetches on every open, and the next live event is judged against the refetched lastSeq', async () => {
    const { live, cached, listRequests, serverAdds } = await setup()
    act(() => live.open())
    await waitFor(() => expect(listRequests).toHaveBeenCalledTimes(1))
    const missed = serverAdds({ priority: 'high' })
    act(() => live.open())
    await waitFor(() => expect(cached()?.lastSeq).toBe(5))
    const next = serverAdds({ status: 'done' })

    send(live, JSON.stringify(missed))
    send(live, JSON.stringify(next))

    expect(listRequests).toHaveBeenCalledTimes(2)
    expect(cached()?.lastSeq).toBe(6)
    expect(cached()?.requests.find((request) => request.id === REQUEST_A)).toMatchObject({ priority: 'high', status: 'done' })
  })

  it('T-2.72 ends at the applied event\'s lastSeq when an older list fetch lands after the event was applied', async () => {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
    const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
    const live = createFakeLiveSource()
    const { queryClient } = renderLiveHook(
      () => {
        useRequests()
        return useLiveEvents()
      },
      client,
      live.source,
    )
    const cached = () => queryClient.getQueryData<ListRequestsResponse>(requestsQueryKey)
    await waitFor(() => expect(cached()?.lastSeq).toBe(1))

    // The old fetch reads the server while it holds event 1 only, and its response is held back.
    const realList = client.listRequests.bind(client)
    const read = deferred()
    const landing = deferred()
    let calls = 0
    vi.spyOn(client, 'listRequests').mockImplementation(async () => {
      if (++calls > 1) return realList()
      const old = await realList()
      read.release()
      await landing.promise
      return old
    })
    act(() => live.open())
    await read.promise
    const outcome = engine.update(REQUEST_A, { actor: 'Bob', changes: { priority: 'high' } })
    if (!outcome.ok) throw new Error('setup failed')

    send(live, JSON.stringify(outcome.value))
    expect(cached()?.lastSeq).toBe(2)
    landing.release()
    await waitFor(() => expect(queryClient.isFetching({ queryKey: requestsQueryKey })).toBe(0))

    expect(cached()?.lastSeq).toBe(2)
    expect(cached()?.requests[0]?.priority).toBe('high')
  })
})
