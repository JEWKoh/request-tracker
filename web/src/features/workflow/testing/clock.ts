import { act } from '@testing-library/react'
import { vi } from 'vitest'

// For tests that use fake timers. Only the timers and the date are faked, so promises and fetch keep working.
export function useFakeTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
}

export const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

// TanStack Query and React pass a result on through timers of 0 ms. This moves the clock by 10 ms
// so that they run, which is more than the polling waits are checked to.
export const settle = () => advance(10)
