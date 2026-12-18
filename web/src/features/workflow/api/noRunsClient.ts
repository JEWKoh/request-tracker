import type { RunsClient } from './RunsClient'

// A client for a page with no workflow service behind it. It never makes a network call.
export const noRunsClient: RunsClient = { listRuns: async () => [] }
