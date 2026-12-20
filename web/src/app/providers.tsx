'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { createHealthClients, HealthClientsProvider } from '../features/health'
import { eventsQueryKey } from '../features/history'
import { createLiveEventSource, LiveEventSourceProvider } from '../features/realtime'
import {
  createDemoChannel,
  createDraftClient,
  createTrackerClient,
  DemoClient,
  DraftClientProvider,
  requestsQueryKey,
  TrackerClientProvider,
} from '../features/requests'
import { createRunsClient, DemoRunsClient, RunsClientProvider, runsQueryKey } from '../features/workflow'

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  // One channel per tab, shared by the client that posts and the live source that listens.
  const [channel] = useState(createDemoChannel)
  const [client] = useState(() => createTrackerClient(channel))
  const [liveSource] = useState(() => createLiveEventSource(channel))
  // Null in demo mode, which has no drafts.
  const [draftClient] = useState(createDraftClient)
  // Null in demo mode, where no service runs and the status bar is hidden.
  const [healthClients] = useState(createHealthClients)
  // In demo mode the mock workflow reads creations from the DemoClient. It tells the page when a run changes and
  // when it assigns a request.
  const [runsClient] = useState(() =>
    createRunsClient(
      client instanceof DemoClient
        ? {
            source: client,
            onAssigned: (requestId) => {
              void queryClient.invalidateQueries({ queryKey: requestsQueryKey })
              void queryClient.invalidateQueries({ queryKey: eventsQueryKey(requestId) })
            },
            onChange: () => void queryClient.invalidateQueries({ queryKey: runsQueryKey }),
          }
        : undefined,
    ),
  )

  // The mock listens only while the page is mounted. React may create the state twice in development,
  // and only the client that is used gets started.
  useEffect(() => (runsClient instanceof DemoRunsClient ? runsClient.start() : undefined), [runsClient])

  return (
    <QueryClientProvider client={queryClient}>
      <TrackerClientProvider client={client}>
        <DraftClientProvider client={draftClient}>
          <LiveEventSourceProvider source={liveSource}>
            <RunsClientProvider client={runsClient}>
              <HealthClientsProvider clients={healthClients}>{children}</HealthClientsProvider>
            </RunsClientProvider>
          </LiveEventSourceProvider>
        </DraftClientProvider>
      </TrackerClientProvider>
    </QueryClientProvider>
  )
}
