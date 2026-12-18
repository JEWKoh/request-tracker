import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { TrackerClientProvider } from '../api/TrackerClientProvider'
import type { TrackerClient } from '../api/TrackerClient'

// Renders with the given client and a fresh QueryClient that never retries.
export function renderWithProviders(ui: ReactElement, client: TrackerClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const result = render(
    <QueryClientProvider client={queryClient}>
      <TrackerClientProvider client={client}>{ui}</TrackerClientProvider>
    </QueryClientProvider>,
  )
  return { ...result, queryClient }
}
