import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { TrackerClientProvider, type TrackerClient } from '../../requests'
import { LiveEventSourceProvider } from '../api/LiveEventSourceProvider'
import type { LiveEventSource } from '../api/LiveEventSource'

function makeWrapper(client: TrackerClient, source: LiveEventSource) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <TrackerClientProvider client={client}>
          <LiveEventSourceProvider source={source}>{children}</LiveEventSourceProvider>
        </TrackerClientProvider>
      </QueryClientProvider>
    )
  }
  return { Wrapper, queryClient }
}

// Renders with the given client, a fresh QueryClient that never retries, and a live source.
export function renderWithLive(ui: ReactElement, client: TrackerClient, source: LiveEventSource) {
  const { Wrapper, queryClient } = makeWrapper(client, source)
  return { ...render(ui, { wrapper: Wrapper }), queryClient }
}

export function renderLiveHook<T>(hook: () => T, client: TrackerClient, source: LiveEventSource) {
  const { Wrapper, queryClient } = makeWrapper(client, source)
  return { ...renderHook(hook, { wrapper: Wrapper }), queryClient }
}
