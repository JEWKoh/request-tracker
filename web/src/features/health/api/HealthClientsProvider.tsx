'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { HealthClients } from './createHealthClients'

// Without a provider there are no clients, so a tree that shows no status bar (such as a test of the
// request list) works as it did before Part 4. Providers always supplies the clients, or null in demo mode.
const HealthClientsContext = createContext<HealthClients | null>(null)

export function HealthClientsProvider({ clients, children }: { clients: HealthClients | null; children: ReactNode }) {
  return <HealthClientsContext.Provider value={clients}>{children}</HealthClientsContext.Provider>
}

export function useHealthClients(): HealthClients | null {
  return useContext(HealthClientsContext)
}
