import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpClient, requestsQueryKey } from '../../requests'
import { created, createEngine, fakeHistoryFetch, REQUEST_A } from '../../requests/testing'
import { RunsError } from '../api/RunsClient'
import { advance, fakeRunsClient, renderRunsHook, run, settle, useFakeTimers } from '../testing'
import { useRuns } from './useRuns'

beforeEach(() => {
  useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function oneRequest() {
  const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
  return { engine, trackerClient: new HttpClient('http://history.test', fakeHistoryFetch(engine)) }
}

describe('useRuns', () => {
  it('T-3.101 refetches after 2 s while a run is running, and stops once it has succeeded', async () => {
    const { trackerClient } = oneRequest()
    const runsClient = fakeRunsClient([run(1, REQUEST_A, 'running')], [run(1, REQUEST_A, 'succeeded')])
    const view = renderRunsHook(() => useRuns({ random: () => 0 }), trackerClient, runsClient)

    await advance(0)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    expect(view.result.current.data).toEqual([run(1, REQUEST_A, 'running')])

    await advance(1999)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)
    await settle()
    expect(view.result.current.data).toEqual([run(1, REQUEST_A, 'succeeded')])

    await advance(60_000)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)
  })

  it('T-3.119 polls every 2 s for a request with no run, stops after 30 s, and the request has no run status', async () => {
    const { trackerClient } = oneRequest()
    const runsClient = fakeRunsClient([])
    const view = renderRunsHook(() => useRuns({ random: () => 0 }), trackerClient, runsClient)

    await advance(0)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(1999)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)

    // One more fetch every 2 s, up to the fetch at 30 s.
    for (let calls = 3; calls <= 16; calls++) {
      await advance(2000)
      expect(runsClient.listRuns).toHaveBeenCalledTimes(calls)
    }

    await advance(60_000)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(16)
    expect(view.result.current.data).toEqual([])
    expect(view.result.current.isError).toBe(false)
  })

  it('T-3.120 retries after 0.5 s, 1 s and 2 s while fetches fail, with random returning 0, then recovers', async () => {
    const { trackerClient } = oneRequest()
    const runsClient = fakeRunsClient(new RunsError(), new RunsError(), new RunsError(), [run(1, REQUEST_A, 'succeeded')])
    const view = renderRunsHook(() => useRuns({ random: () => 0 }), trackerClient, runsClient)

    await advance(0)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    expect(view.result.current.isError).toBe(true)

    await advance(499)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)

    await advance(999)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(3)

    await advance(1999)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(3)
    expect(view.result.current.isError).toBe(true)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(4)
    await settle()
    expect(view.result.current.isError).toBe(false)
    expect(view.result.current.data).toEqual([run(1, REQUEST_A, 'succeeded')])
  })

  it('T-3.120 doubles the wait after each failure and never waits more than 30 s, with random returning 1', async () => {
    const { trackerClient } = oneRequest()
    const failures = Array.from({ length: 12 }, () => new RunsError())
    const runsClient = fakeRunsClient(...failures, [run(1, REQUEST_A, 'succeeded')])
    renderRunsHook(() => useRuns({ random: () => 1 }), trackerClient, runsClient)

    await advance(0)
    // With random returning 1 the waits are 1, 2, 4, 8, 16 and then 30 s each.
    for (const wait of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
      const before = runsClient.listRuns.mock.calls.length
      await advance(wait - 1)
      expect(runsClient.listRuns).toHaveBeenCalledTimes(before)
      await advance(1)
      expect(runsClient.listRuns).toHaveBeenCalledTimes(before + 1)
    }
  })

  it('T-3.120 starts again at 0.5 s when fetches fail after one has succeeded', async () => {
    const { trackerClient } = oneRequest()
    // Fails, succeeds with an unfinished run, then fails twice in a row, then succeeds.
    const runsClient = fakeRunsClient(new RunsError(), [run(1, REQUEST_A, 'running')], new RunsError(), new RunsError(), [run(1, REQUEST_A, 'succeeded')])
    renderRunsHook(() => useRuns({ random: () => 0 }), trackerClient, runsClient)

    await advance(0)
    await advance(500)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)
    await advance(2000)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(3)

    await advance(499)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(3)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(4)

    await advance(999)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(4)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(5)
  })

  it('T-3.120 keeps the retry time when the hook renders again during the wait', async () => {
    const { trackerClient } = oneRequest()
    const runsClient = fakeRunsClient(new RunsError(), [run(1, REQUEST_A, 'succeeded')])
    // The first value gives a wait of 0.5 s. Any later value would give 1 s.
    const random = vi.fn<() => number>().mockReturnValueOnce(0).mockReturnValue(1)
    const view = renderRunsHook(() => useRuns({ random }), trackerClient, runsClient)

    await advance(0)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(100)
    view.rerender()
    await advance(399)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(1)

    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)
  })

  it('T-3.121 starts polling again at 2 s when a request without a run appears after polling stopped', async () => {
    const { engine, trackerClient } = oneRequest()
    const runsClient = fakeRunsClient([run(1, REQUEST_A, 'succeeded')])
    const view = renderRunsHook(() => useRuns({ random: () => 0 }), trackerClient, runsClient)
    await advance(0)
    await advance(60_000)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)

    const outcome = engine.create({ title: 'Add export', actor: 'Alice' })
    expect(outcome.ok).toBe(true)
    await act(async () => {
      await view.queryClient.invalidateQueries({ queryKey: requestsQueryKey })
    })
    await advance(0)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)

    await advance(1999)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(2)
  })
})
