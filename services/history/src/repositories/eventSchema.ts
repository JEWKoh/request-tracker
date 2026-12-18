import { z } from 'zod'
import type { Event } from '../domain/types.js'

const changesSchema = z
  .strictObject({
    title: z.string(),
    priority: z.enum(['low', 'normal', 'high']),
    status: z.enum(['open', 'in_progress', 'done']),
    assignee: z.string().nullable(),
  })
  .partial()

// Checks each line read from the event log. A line that fails is corrupt.
export const eventSchema: z.ZodType<Event> = z.strictObject({
  id: z.uuid(),
  seq: z.int().positive(),
  requestId: z.uuid(),
  type: z.enum(['request.created', 'request.updated', 'request.undone']),
  actor: z.enum(['Alice', 'Bob', 'workflow']),
  at: z.iso.datetime(),
  changes: changesSchema,
  undoes: z.uuid().optional(),
})
