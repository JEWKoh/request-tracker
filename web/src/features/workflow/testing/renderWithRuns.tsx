import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { TrackerClientProvider, type TrackerClient } from '../../requests'
import { RunsClientProvider } from '../api/RunsClientProvider'
import type { RunsClient } from '../api/RunsClient'

function makeWrapper(trackerClient: TrackerClient, runsClient: RunsClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <TrackerClientProvider client={trackerClient}>
          <RunsClientProvider client={runsClient}>{children}</RunsClientProvider>
        </TrackerClientProvider>
      </QueryClientProvider>
    )
  }
  return { Wrapper, queryClient }
}

// Renders with the given clients and a fresh QueryClient that never retries.
export function renderWithRuns(ui: ReactElement, trackerClient: TrackerClient, runsClient: RunsClient) {
  const { Wrapper, queryClient } = makeWrapper(trackerClient, runsClient)
  return { ...render(ui, { wrapper: Wrapper }), queryClient }
}

export function renderRunsHook<T>(hook: () => T, trackerClient: TrackerClient, runsClient: RunsClient) {
  const { Wrapper, queryClient } = makeWrapper(trackerClient, runsClient)
  return { ...renderHook(hook, { wrapper: Wrapper }), queryClient }
}
