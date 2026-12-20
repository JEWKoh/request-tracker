import { healthSchema, type HealthClient } from './HealthClient'

// A service that never answers is shown as down after this long.
const TIMEOUT_MS = 2000

export class HttpHealthClient implements HealthClient {
  private readonly baseUrl: string

  constructor(
    baseUrl: string,
    private readonly fetchFn: typeof fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  // GET /health is open to any caller, so no header and no token are sent. The abort covers the body too.
  async isUp(): Promise<boolean> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await this.fetchFn(`${this.baseUrl}/health`, { signal: controller.signal })
      if (response.status !== 200) return false
      return healthSchema.safeParse(await response.json()).success
    } catch {
      return false
    } finally {
      clearTimeout(timer)
    }
  }
}
