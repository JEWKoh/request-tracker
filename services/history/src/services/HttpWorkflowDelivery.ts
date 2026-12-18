import type { Event } from '../domain/types.js'
import type { DeliveryResult, WorkflowDelivery } from './WorkflowDelivery.js'

// Posts an event to workflow. Only the status is used, and the body is never read. A redirect
// is an error, so the token is never sent to another address.
export class HttpWorkflowDelivery implements WorkflowDelivery {
  constructor(
    private readonly workflowUrl: string,
    private readonly token: string,
    private readonly fetchFn: typeof fetch,
    private readonly timeoutMs = 2000,
  ) {}

  async deliver(event: Event): Promise<DeliveryResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchFn(new URL('/events', this.workflowUrl), {
        method: 'POST',
        headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(event),
        redirect: 'error',
        signal: controller.signal,
      })
      return response.status === 202 ? { ok: true } : { ok: false, reason: `status ${response.status}` }
    } catch (error) {
      // A rejection, a redirect or the abort: not delivered. Only the error name is kept, because
      // a message could hold anything, including the token.
      return { ok: false, reason: error instanceof Error ? error.name : 'unknown error' }
    } finally {
      clearTimeout(timer)
    }
  }
}
