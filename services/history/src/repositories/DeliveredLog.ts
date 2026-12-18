// The ids of request.created events that workflow has accepted.
export interface DeliveredLog {
  has(eventId: string): boolean
  add(eventId: string): Promise<void>
}
