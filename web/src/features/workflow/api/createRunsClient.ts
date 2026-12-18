import { DemoRunsClient, type DemoRunsOptions } from './DemoRunsClient'
import { HttpRunsClient } from './HttpRunsClient'
import type { RunsClient } from './RunsClient'

// In demo mode there is no workflow service. The mock reads creations from the demo client instead.
export type DemoRuns = Pick<DemoRunsOptions, 'source' | 'onAssigned' | 'onChange'>

// NEXT_PUBLIC_DEMO and NEXT_PUBLIC_WORKFLOW_URL are read as literal properties so that
// Next.js can inline them at build time.
export function createRunsClient(demo?: DemoRuns): RunsClient {
  if (process.env.NEXT_PUBLIC_DEMO === 'true') {
    if (!demo) throw new Error('Demo mode needs the demo client to mock workflow.')
    return new DemoRunsClient({
      ...demo,
      setTimer: (callback, ms) => setTimeout(callback, ms),
      newId: () => crypto.randomUUID(),
    })
  }

  const workflowUrl = process.env.NEXT_PUBLIC_WORKFLOW_URL
  if (!workflowUrl) throw new Error('NEXT_PUBLIC_WORKFLOW_URL is not set. Copy web/.env.example to web/.env.')
  // Wrapped so that fetch is called without HttpRunsClient as `this`, which browsers reject.
  return new HttpRunsClient(workflowUrl, (input, init) => fetch(input, init))
}
