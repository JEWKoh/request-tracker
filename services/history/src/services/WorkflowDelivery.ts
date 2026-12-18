import type { Event } from '../domain/types.js'

// ok only when workflow accepted the event with 202. Otherwise the reason is the status, such as
// "status 500", or the error name, such as "TypeError". It never holds a token, a header or a body.
export type DeliveryResult = { ok: true } | { ok: false; reason: string }

// Hands one request.created event to workflow. It never throws, so a failed delivery is only a
// reason to try again later.
export interface WorkflowDelivery {
  deliver(event: Event): Promise<DeliveryResult>
}
