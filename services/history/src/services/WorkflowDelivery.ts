import type { Event } from '../domain/types.js'

// Hands one request.created event to workflow. Resolves to true only when workflow accepted it
// with 202. It never throws, so a failed delivery is only a reason to try again later.
export interface WorkflowDelivery {
  deliver(event: Event): Promise<boolean>
}
