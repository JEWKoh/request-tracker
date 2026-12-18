'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { HttpClient, TrackerClientProvider, type TrackerClient } from '../features/requests'

function createClient(): TrackerClient {
  const historyUrl = process.env.NEXT_PUBLIC_HISTORY_URL
  if (!historyUrl) throw new Error('NEXT_PUBLIC_HISTORY_URL is not set. Copy web/.env.example to web/.env.')
  // Wrapped so that fetch is called without HttpClient as `this`, which browsers reject.
  return new HttpClient(historyUrl, (input, init) => fetch(input, init))
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [client] = useState(createClient)

  return (
    <QueryClientProvider client={queryClient}>
      <TrackerClientProvider client={client}>{children}</TrackerClientProvider>
    </QueryClientProvider>
  )
}
