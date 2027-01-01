import { z } from 'zod'
import type { Event } from '../domain/types.js'

// Stored trimmed, so a value that changes when trimmed is not accepted.
const trimmed = (value: string) => value === value.trim()

const title = z.string().min(1).max(200).refine(trimmed)
const priority = z.enum(['low', 'normal', 'high'])
const status = z.enum(['open', 'in_progress', 'done'])
const assignee = z.string().min(1).max(50).refine(trimmed).nullable()

// A created event holds the whole request. The other two hold only what changed.
const allFields = z.strictObject({ title, priority, status, assignee })
const someFields = allFields.partial()

const base = {
  id: z.uuid(),
  seq: z.int().positive(),
  requestId: z.uuid(),
  actor: z.enum(['Alice', 'Bob', 'workflow']),
  at: z.iso.datetime(),
}

// Checks each line read from the event log. A line that fails is corrupt. `undoes` is required on an undone
// event and not allowed on any other, and the order of the seq values is checked where the log is read.
export const eventSchema: z.ZodType<Event> = z.discriminatedUnion('type', [
  z.strictObject({ ...base, type: z.literal('request.created'), changes: allFields }),
  z.strictObject({ ...base, type: z.literal('request.updated'), changes: someFields }),
  z.strictObject({ ...base, type: z.literal('request.undone'), changes: someFields, undoes: z.uuid() }),
])
