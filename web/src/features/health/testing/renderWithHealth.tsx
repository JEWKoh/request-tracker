import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { HealthClientsProvider } from '../api/HealthClientsProvider'
import type { HealthClients } from '../api/createHealthClients'

function makeWrapper(clients: HealthClients | null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <HealthClientsProvider clients={clients}>{children}</HealthClientsProvider>
      </QueryClientProvider>
    )
  }
  return { Wrapper, queryClient }
}

// Renders with the given health clients, or none, and a fresh QueryClient that never retries.
export function renderWithHealth(ui: ReactElement, clients: HealthClients | null) {
  const { Wrapper, queryClient } = makeWrapper(clients)
  return { ...render(ui, { wrapper: Wrapper }), queryClient }
}

export function renderHealthHook<T>(hook: () => T, clients: HealthClients | null) {
  const { Wrapper, queryClient } = makeWrapper(clients)
  return { ...renderHook(hook, { wrapper: Wrapper }), queryClient }
}
