'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { noRunsClient } from './noRunsClient'
import type { RunsClient } from './RunsClient'

// Without a provider there are no runs, so a tree that shows no run status (such as a test of
// the request list) works as it did before Part 3. Providers always supplies a client.
const RunsClientContext = createContext<RunsClient>(noRunsClient)

export function RunsClientProvider({ client, children }: { client: RunsClient; children: ReactNode }) {
  return <RunsClientContext.Provider value={client}>{children}</RunsClientContext.Provider>
}

export function useRunsClient(): RunsClient {
  return useContext(RunsClientContext)
}
