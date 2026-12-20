import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { DraftClientProvider, TrackerClientProvider, type DraftClient, type TrackerClient } from '../../requests'

// Renders with the given clients and a fresh QueryClient that never retries. A null draft client is
// demo mode, where there are no drafts.
export function renderWithDrafts(ui: ReactElement, trackerClient: TrackerClient, draftClient: DraftClient | null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const result = render(
    <QueryClientProvider client={queryClient}>
      <TrackerClientProvider client={trackerClient}>
        <DraftClientProvider client={draftClient}>{ui}</DraftClientProvider>
      </TrackerClientProvider>
    </QueryClientProvider>,
  )
  return { ...result, queryClient }
}
