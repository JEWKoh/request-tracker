'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { LiveEventSource } from './LiveEventSource'

// Without a provider there is no live source, so a tree that never connects (such as a test
// of the request list) works as it did before Part 2. Providers always supplies one.
const noSource: LiveEventSource = { subscribe: () => () => {} }

const LiveEventSourceContext = createContext<LiveEventSource>(noSource)

export function LiveEventSourceProvider({ source, children }: { source: LiveEventSource; children: ReactNode }) {
  return <LiveEventSourceContext.Provider value={source}>{children}</LiveEventSourceContext.Provider>
}

export function useLiveEventSource(): LiveEventSource {
  return useContext(LiveEventSourceContext)
}
