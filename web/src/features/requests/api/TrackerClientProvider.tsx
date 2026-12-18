'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { TrackerClient } from './TrackerClient'

const TrackerClientContext = createContext<TrackerClient | null>(null)

export function TrackerClientProvider({ client, children }: { client: TrackerClient; children: ReactNode }) {
  return <TrackerClientContext.Provider value={client}>{children}</TrackerClientContext.Provider>
}

export function useTrackerClient(): TrackerClient {
  const client = useContext(TrackerClientContext)
  if (!client) throw new Error('useTrackerClient must be used inside TrackerClientProvider')
  return client
}
