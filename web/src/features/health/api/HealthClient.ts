import { z } from 'zod'

// Whether one service answers, as shown in the status bar. checking is the state before the first answer.
export type ServiceState = 'checking' | 'up' | 'down'

// web only asks. It never changes a service and never holds a service token.
export interface HealthClient {
  // Never throws. Anything but a valid answer from the service is false.
  isUp(): Promise<boolean>
}

// GET /health returns only this, so anything else means it is not our service answering.
export const healthSchema = z.strictObject({ status: z.literal('ok') })
