import { healthSchema, type HealthClient } from './HealthClient'

export class HttpHealthClient implements HealthClient {
  private readonly baseUrl: string

  constructor(
    baseUrl: string,
    private readonly fetchFn: typeof fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  // GET /health is open to any caller, so no header and no token are sent.
  async isUp(): Promise<boolean> {
    try {
      const response = await this.fetchFn(`${this.baseUrl}/health`)
      if (response.status !== 200) return false
      return healthSchema.safeParse(await response.json()).success
    } catch {
      return false
    }
  }
}
