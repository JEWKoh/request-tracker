import { z } from 'zod'

// web keeps its own copy of the Run contract in SPEC.md section 5.
// Every schema is strict, so a response with an unknown field is rejected.

export const runStatusSchema = z.enum(['pending', 'running', 'succeeded', 'failed'])

export const runSchema = z.strictObject({
  id: z.uuid(),
  eventId: z.uuid(),
  requestId: z.uuid(),
  status: runStatusSchema,
  attempts: z.int().min(0).max(3),
})

export const runListSchema = z.array(runSchema)

export type Run = z.infer<typeof runSchema>
