import type { HealthClient } from './HealthClient'
import { HttpHealthClient } from './HttpHealthClient'

export type HealthClients = { history: HealthClient; workflow: HealthClient }

// Wrapped so that fetch is called without HttpHealthClient as `this`, which browsers reject.
const callFetch: typeof fetch = (...args) => fetch(...args)

// NEXT_PUBLIC_DEMO, NEXT_PUBLIC_HISTORY_URL and NEXT_PUBLIC_WORKFLOW_URL are read as literal properties
// so that Next.js can inline them at build time. realtime has no client here: its state comes from the WebSocket.
export function createHealthClients(): HealthClients | null {
  // Demo mode has no services, so there is nothing to check.
  if (process.env.NEXT_PUBLIC_DEMO === 'true') return null

  const historyUrl = process.env.NEXT_PUBLIC_HISTORY_URL
  if (!historyUrl) throw new Error('NEXT_PUBLIC_HISTORY_URL is not set. Copy web/.env.example to web/.env.')
  const workflowUrl = process.env.NEXT_PUBLIC_WORKFLOW_URL
  if (!workflowUrl) throw new Error('NEXT_PUBLIC_WORKFLOW_URL is not set. Copy web/.env.example to web/.env.')
  return { history: new HttpHealthClient(historyUrl, callFetch), workflow: new HttpHealthClient(workflowUrl, callFetch) }
}
