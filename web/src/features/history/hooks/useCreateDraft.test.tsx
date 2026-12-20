import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { errorMessage } from '../../requests'
import { eventId, REQUEST_A } from '../../requests/testing'
import { useCreateDraft } from './useCreateDraft'
import { useMergeDraft } from './useMergeDraft'

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

describe('draft hooks without a draft client', () => {
  it('T-5.50 useCreateDraft rejects, with a message that is safe to show, when there is no draft client', async () => {
    const { result } = renderHook(() => useCreateDraft(REQUEST_A), { wrapper })

    const error = await result.current.mutateAsync(eventId(1)).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect(errorMessage(error)).toBe('Something went wrong. Please try again.')
  })

  it('T-5.51 useMergeDraft rejects, with a message that is safe to show, when there is no draft client', async () => {
    const { result } = renderHook(() => useMergeDraft(), { wrapper })

    const error = await result.current
      .mutateAsync({ draft: { draftId: 'd', requestId: REQUEST_A, branchEventId: eventId(1) } })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect(errorMessage(error)).toBe('Something went wrong. Please try again.')
  })
})
