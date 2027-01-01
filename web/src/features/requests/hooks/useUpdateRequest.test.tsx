import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { eventsQueryKey } from '../../history'
import { HttpClient } from '../api/HttpClient'
import { TrackerClientProvider } from '../api/TrackerClientProvider'
import { createEngine } from '../api/engine/engine'
import { created, fakeHistoryFetch, REQUEST_A } from '../testing'
import { useUpdateRequest } from './useUpdateRequest'

describe('useUpdateRequest', () => {
  it('T-6.49 invalidates the events of the request with eventsQueryKey(id) when a save finishes', async () => {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
    const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    function wrapper({ children }: { children: ReactNode }) {
      return (
        <QueryClientProvider client={queryClient}>
          <TrackerClientProvider client={client}>{children}</TrackerClientProvider>
        </QueryClientProvider>
      )
    }
    const { result } = renderHook(() => useUpdateRequest(), { wrapper })

    await act(() => result.current.mutateAsync({ id: REQUEST_A, changes: { priority: 'high' } }))

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: eventsQueryKey(REQUEST_A) }))
  })
})
