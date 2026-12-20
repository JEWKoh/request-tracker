import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { advance, settle, useFakeTimers } from '../../workflow/testing'
import { fakeHealthClient, renderHealthHook } from '../testing'
import { useServiceHealth } from './useServiceHealth'

beforeEach(() => {
  useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useServiceHealth', () => {
  it('T-4.21 is checking before the first answer, up, then down after the next 5-second refetch, with no retry in between', async () => {
    const history = fakeHealthClient(true, false)
    const view = renderHealthHook(() => useServiceHealth('history'), { history, workflow: fakeHealthClient(true) })

    expect(view.result.current).toBe('checking')
    await settle()
    expect(view.result.current).toBe('up')
    expect(history.isUp).toHaveBeenCalledTimes(1)

    await advance(4_900)
    expect(history.isUp).toHaveBeenCalledTimes(1)
    expect(view.result.current).toBe('up')

    await advance(100)
    await settle()
    expect(history.isUp).toHaveBeenCalledTimes(2)
    expect(view.result.current).toBe('down')

    await advance(4_900)
    expect(history.isUp).toHaveBeenCalledTimes(2)
  })

  it('T-4.21 asks the client of its own service', async () => {
    const history = fakeHealthClient(true)
    const workflow = fakeHealthClient(false)
    const view = renderHealthHook(() => useServiceHealth('workflow'), { history, workflow })

    await settle()

    expect(view.result.current).toBe('down')
    expect(workflow.isUp).toHaveBeenCalledTimes(1)
    expect(history.isUp).not.toHaveBeenCalled()
  })

  it('T-4.21 stays checking and asks nothing when there are no health clients', async () => {
    const view = renderHealthHook(() => useServiceHealth('history'), null)

    await advance(10_000)

    expect(view.result.current).toBe('checking')
  })
})
