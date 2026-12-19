import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { LiveEventSourceProvider } from '../api/LiveEventSourceProvider'
import type { LiveEventSource } from '../api/LiveEventSource'
import { createFakeConnectionSource, createFakeLiveSource } from '../testing'
import { useLiveConnection } from './useLiveConnection'

function wrapperFor(source: LiveEventSource) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <LiveEventSourceProvider source={source}>{children}</LiveEventSourceProvider>
  }
}

describe('useLiveConnection', () => {
  it('T-4.26 follows the connection state of a source that has one', () => {
    const fake = createFakeConnectionSource()
    const { result } = renderHook(() => useLiveConnection(), { wrapper: wrapperFor(fake.source) })
    expect(result.current).toBe('checking')

    act(() => fake.setConnection('up'))
    expect(result.current).toBe('up')

    act(() => fake.setConnection('down'))
    expect(result.current).toBe('down')

    act(() => fake.setConnection('up'))
    expect(result.current).toBe('up')
  })

  it('T-4.26 reads the state the source already has when the component mounts', () => {
    const fake = createFakeConnectionSource('up')

    const { result } = renderHook(() => useLiveConnection(), { wrapper: wrapperFor(fake.source) })

    expect(result.current).toBe('up')
  })

  it('T-4.26 stops listening when the component unmounts', () => {
    const fake = createFakeConnectionSource()
    const { unmount } = renderHook(() => useLiveConnection(), { wrapper: wrapperFor(fake.source) })
    expect(fake.listenerCount()).toBe(1)

    unmount()

    expect(fake.listenerCount()).toBe(0)
  })

  it('T-4.26 is checking for a source that has no connection state, and without a provider', () => {
    const live = createFakeLiveSource()
    const withSource = renderHook(() => useLiveConnection(), { wrapper: wrapperFor(live.source) })
    live.open()
    const withoutProvider = renderHook(() => useLiveConnection())

    expect(withSource.result.current).toBe('checking')
    expect(withoutProvider.result.current).toBe('checking')
  })
})
