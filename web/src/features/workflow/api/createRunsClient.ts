import { HttpRunsClient } from './HttpRunsClient'
import { noRunsClient } from './noRunsClient'
import type { RunsClient } from './RunsClient'

// NEXT_PUBLIC_DEMO and NEXT_PUBLIC_WORKFLOW_URL are read as literal properties so that
// Next.js can inline them at build time.
export function createRunsClient(): RunsClient {
  // Demo mode has no workflow service and makes no network call to it.
  if (process.env.NEXT_PUBLIC_DEMO === 'true') return noRunsClient

  const workflowUrl = process.env.NEXT_PUBLIC_WORKFLOW_URL
  if (!workflowUrl) throw new Error('NEXT_PUBLIC_WORKFLOW_URL is not set. Copy web/.env.example to web/.env.')
  // Wrapped so that fetch is called without HttpRunsClient as `this`, which browsers reject.
  return new HttpRunsClient(workflowUrl, (input, init) => fetch(input, init))
}
