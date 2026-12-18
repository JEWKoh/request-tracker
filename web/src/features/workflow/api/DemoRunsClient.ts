import type { CreatedRequest } from '../../requests'
import type { RunsClient } from './RunsClient'
import type { Run } from './schemas'

// What the mock workflow needs from demo mode's mock history. DemoClient satisfies it.
export type DemoRunsSource = {
  onCreated(listener: (created: CreatedRequest) => void): () => void
  assignOnCall(requestId: string): Promise<'assigned' | 'nothing_to_do'>
}

export type DemoRunsOptions = {
  source: DemoRunsSource
  // Called with the request id after the mock assigned the request, so the page can read the change.
  // A tab does not hear its own channel messages, so it has to be told.
  onAssigned: (requestId: string) => void
  // Called after a run is created and after it changes, so the page can read each step. The page only
  // fetches the runs every 2 s, which is slower than the mock's steps.
  onChange: () => void
  setTimer: (callback: () => void, ms: number) => unknown
  newId: () => string
  stepMs?: number
}

// Mocks workflow in the browser, in demo mode. Each request created in this tab gets a run that moves
// from pending to running to succeeded, one step apart. A high priority request is assigned to on-call
// just before its run succeeds. A mock run never fails. Runs live in memory only, so a refresh clears them.
export class DemoRunsClient implements RunsClient {
  // A Map keeps the runs in creation order.
  private readonly runs = new Map<string, Run>()
  private readonly stepMs: number

  constructor(private readonly options: DemoRunsOptions) {
    this.stepMs = options.stepMs ?? 1000
  }

  // Starts making runs for the requests created from now on, and returns the function that stops it.
  // It is separate from the constructor so that React can create the client twice, in development, and
  // keep only the one it uses.
  start(): () => void {
    return this.options.source.onCreated(({ requestId, priority }) => this.add(requestId, priority))
  }

  async listRuns(): Promise<Run[]> {
    return [...this.runs.values()].map((run) => ({ ...run }))
  }

  private add(requestId: string, priority: CreatedRequest['priority']): void {
    const run: Run = { id: this.options.newId(), eventId: this.options.newId(), requestId, status: 'pending', attempts: 0 }
    this.runs.set(run.id, run)
    this.options.onChange()
    this.options.setTimer(() => {
      this.runs.set(run.id, { ...run, status: 'running', attempts: 1 })
      this.options.onChange()
      this.options.setTimer(() => void this.finish(run.id, requestId, priority), this.stepMs)
    }, this.stepMs)
  }

  private async finish(runId: string, requestId: string, priority: CreatedRequest['priority']): Promise<void> {
    if (priority === 'high') {
      try {
        if ((await this.options.source.assignOnCall(requestId)) === 'assigned') this.options.onAssigned(requestId)
      } catch {
        // The mock never fails a run. The request stays as it was.
      }
    }
    const run = this.runs.get(runId)
    if (run) this.runs.set(runId, { ...run, status: 'succeeded' })
    this.options.onChange()
  }
}
