import type { Logger } from '../config/logger.js'
import type { Event } from '../domain/types.js'
import type { DeliveredLog } from '../repositories/DeliveredLog.js'
import type { EventReader } from '../repositories/EventStore.js'
import type { WorkflowDelivery } from './WorkflowDelivery.js'

export type Timers = { setTimeout(callback: () => void, ms: number): unknown }

// Real timers that never keep the process alive.
export const realTimers: Timers = { setTimeout: (callback, ms) => setTimeout(callback, ms).unref() }

// Delivers each request.created event to workflow until it answers 202, one at a time and in
// seq order. A delivery is pending while its event is in the event log and its id is not in
// the delivered log, so pending deliveries survive a restart. An event that workflow rejects with
// a 4xx status parkAfter times in a row is parked: dropped from the queue, not written anywhere,
// and retried after a restart. Any other failure is retried for ever.
export class Outbox {
  private readonly queue: Event[] = []
  private busy = false
  private attempts = 0
  private rejections = 0

  constructor(
    private readonly events: EventReader,
    private readonly delivered: DeliveredLog,
    private readonly delivery: WorkflowDelivery,
    private readonly timers: Timers,
    private readonly logger: Logger,
    private readonly retryMs = 5000,
    private readonly parkAfter = 5,
  ) {}

  start(): void {
    const pending = this.events.readAll().filter((event) => event.type === 'request.created' && !this.delivered.has(event.id))
    this.queue.push(...pending)
    void this.drain()
  }

  enqueue(event: Event): void {
    this.queue.push(event)
    void this.drain()
  }

  // `busy` covers both a delivery in progress and a retry timer that is waiting, so only one
  // delivery or one timer exists at a time.
  private async drain(): Promise<void> {
    if (this.busy) return
    this.busy = true
    for (let event = this.queue[0]; event; event = this.queue[0]) {
      this.attempts++
      const result = await this.delivery.deliver(event)
      if (!result.ok) {
        this.logger.warn(`Delivering event seq ${event.seq} to workflow failed: ${result.reason}.`)
        this.rejections = result.rejected ? this.rejections + 1 : 0
        if (this.rejections >= this.parkAfter) {
          this.logger.error(
            `Parked event seq ${event.seq} after ${this.parkAfter} rejections by workflow: ${result.reason}. It is retried after history restarts.`,
          )
          this.queue.shift()
          this.attempts = 0
          this.rejections = 0
          continue
        }
        return this.retryLater()
      }
      try {
        await this.delivered.add(event.id)
      } catch (error) {
        this.logger.error(`Recording the delivery of event seq ${event.seq} failed.`, error)
        return this.retryLater()
      }
      if (this.attempts > 1) this.logger.warn(`Delivered event seq ${event.seq} to workflow after ${this.attempts} attempts.`)
      this.queue.shift()
      this.attempts = 0
      this.rejections = 0
    }
    this.busy = false
  }

  private retryLater(): void {
    this.timers.setTimeout(() => {
      this.busy = false
      void this.drain()
    }, this.retryMs)
  }
}
