import { z } from 'zod'

const changesSchema = z
  .strictObject({
    title: z.string(),
    priority: z.enum(['low', 'normal', 'high']),
    status: z.enum(['open', 'in_progress', 'done']),
    assignee: z.string().nullable(),
  })
  .partial()

// realtime's own copy of the Event contract (SPEC.md section 5).
export const eventSchema = z.strictObject({
  id: z.uuid(),
  seq: z.int().positive(),
  requestId: z.uuid(),
  type: z.enum(['request.created', 'request.updated', 'request.undone']),
  actor: z.enum(['Alice', 'Bob', 'workflow']),
  at: z.iso.datetime(),
  changes: changesSchema,
  undoes: z.uuid().optional(),
})

export type Event = z.infer<typeof eventSchema>
