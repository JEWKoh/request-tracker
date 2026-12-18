import type { Run } from './schemas'

export const RUNS_UNAVAILABLE_MESSAGE = 'Run status unavailable'

// The only error a RunsClient throws. Its message is always safe to show.
export class RunsError extends Error {
  constructor() {
    super(RUNS_UNAVAILABLE_MESSAGE)
    this.name = 'RunsError'
  }
}

// web only reads runs. It never changes them and never holds a service token.
export interface RunsClient {
  listRuns(): Promise<Run[]>
}
