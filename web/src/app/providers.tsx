'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { createTrackerClient, TrackerClientProvider } from '../features/requests'

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [client] = useState(createTrackerClient)

  return (
    <QueryClientProvider client={queryClient}>
      <TrackerClientProvider client={client}>{children}</TrackerClientProvider>
    </QueryClientProvider>
  )
}
