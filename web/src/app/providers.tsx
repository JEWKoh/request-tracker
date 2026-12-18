'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { createLiveEventSource, LiveEventSourceProvider } from '../features/realtime'
import { createDemoChannel, createTrackerClient, TrackerClientProvider } from '../features/requests'

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  // One channel per tab, shared by the client that posts and the live source that listens.
  const [channel] = useState(createDemoChannel)
  const [client] = useState(() => createTrackerClient(channel))
  const [liveSource] = useState(() => createLiveEventSource(channel))

  return (
    <QueryClientProvider client={queryClient}>
      <TrackerClientProvider client={client}>
        <LiveEventSourceProvider source={liveSource}>{children}</LiveEventSourceProvider>
      </TrackerClientProvider>
    </QueryClientProvider>
  )
}
