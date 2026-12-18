'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { createLiveEventSource, LiveEventSourceProvider } from '../features/realtime'
import { createTrackerClient, TrackerClientProvider } from '../features/requests'

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [client] = useState(createTrackerClient)
  const [liveSource] = useState(createLiveEventSource)

  return (
    <QueryClientProvider client={queryClient}>
      <TrackerClientProvider client={client}>
        <LiveEventSourceProvider source={liveSource}>{children}</LiveEventSourceProvider>
      </TrackerClientProvider>
    </QueryClientProvider>
  )
}
