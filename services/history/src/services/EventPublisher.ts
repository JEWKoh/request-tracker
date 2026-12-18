import type { Event } from '../domain/types.js'

// Sends a persisted event to the live-update service. It returns at once and never throws,
// so a service that is down or slow cannot stop a write from succeeding.
export interface EventPublisher {
  publish(event: Event): void
}
