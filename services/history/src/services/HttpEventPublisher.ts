import type { Logger } from '../config/logger.js'
import type { Event } from '../domain/types.js'
import type { EventPublisher } from './EventPublisher.js'

// Posts each event to realtime. Only the seq and the status or error name are logged.
// The token, the headers and the body never reach a log.
export class HttpEventPublisher implements EventPublisher {
  constructor(
    private readonly realtimeUrl: string,
    private readonly token: string,
    private readonly fetchFn: typeof fetch,
    private readonly logger: Logger,
    private readonly timeoutMs = 2000,
  ) {}

  publish(event: Event): void {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    this.send(event, controller.signal)
      .catch((error: unknown) => {
        const name = error instanceof Error ? error.name : 'unknown error'
        this.logger.warn(`Publishing event seq ${event.seq} to realtime failed: ${name}.`)
      })
      .finally(() => clearTimeout(timer))
  }

  private async send(event: Event, signal: AbortSignal): Promise<void> {
    const response = await this.fetchFn(new URL('/publish', this.realtimeUrl), {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(event),
      // A redirect makes fetch reject, so the token never goes to another URL.
      redirect: 'error',
      signal,
    })
    // Only the status is used. Cancel the body so the connection is freed, and ignore a failed cancel.
    void response.body?.cancel().catch(() => undefined)
    if (response.status !== 202) {
      this.logger.warn(`Publishing event seq ${event.seq} to realtime failed with status ${response.status}.`)
    }
  }
}
