'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { DraftClient } from './DraftClient'

// Without a provider, and in demo mode, there is no draft client and the page offers no drafts.
const DraftClientContext = createContext<DraftClient | null>(null)

export function DraftClientProvider({ client, children }: { client: DraftClient | null; children: ReactNode }) {
  return <DraftClientContext.Provider value={client}>{children}</DraftClientContext.Provider>
}

export function useDraftClient(): DraftClient | null {
  return useContext(DraftClientContext)
}
