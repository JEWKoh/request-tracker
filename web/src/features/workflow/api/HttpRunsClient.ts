import { RunsError, type RunsClient } from './RunsClient'
import { runListSchema, type Run } from './schemas'

// Validation details help while developing and are never logged in production builds.
function invalidResponse(issues: unknown): RunsError {
  if (process.env.NODE_ENV === 'development') console.error('Invalid response from workflow', issues)
  return new RunsError()
}

export class HttpRunsClient implements RunsClient {
  private readonly baseUrl: string

  constructor(
    baseUrl: string,
    private readonly fetchFn: typeof fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  // GET /runs needs no token, so none is sent.
  async listRuns(): Promise<Run[]> {
    let response: Response
    try {
      response = await this.fetchFn(`${this.baseUrl}/runs`)
    } catch {
      throw new RunsError()
    }
    if (!response.ok) throw new RunsError()

    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw invalidResponse('The response body is not JSON')
    }

    const parsed = runListSchema.safeParse(body)
    if (!parsed.success) throw invalidResponse(parsed.error.issues)
    return parsed.data
  }
}
