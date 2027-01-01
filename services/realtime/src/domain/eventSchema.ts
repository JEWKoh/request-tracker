import { z } from 'zod'

// Stored trimmed, so a value that changes when trimmed is not accepted.
const trimmed = (value: string) => value === value.trim()

const changesSchema = z
  .strictObject({
    title: z.string().min(1).max(200).refine(trimmed),
    priority: z.enum(['low', 'normal', 'high']),
    status: z.enum(['open', 'in_progress', 'done']),
    assignee: z.string().min(1).max(50).refine(trimmed).nullable(),
  })
  .partial()

// realtime's own copy of the Event contract (SPEC.md section 5).
export const eventSchema = z
  .strictObject({
    id: z.uuid(),
    seq: z.int().positive(),
    requestId: z.uuid(),
    type: z.enum(['request.created', 'request.updated', 'request.undone']),
    actor: z.enum(['Alice', 'Bob', 'workflow']),
    at: z.iso.datetime(),
    changes: changesSchema,
    undoes: z.uuid().optional(),
  })
  .superRefine((event, ctx) => {
    const fields = Object.keys(event.changes)
    if (event.type === 'request.created' && fields.length !== 4) {
      ctx.addIssue({ code: 'custom', path: ['changes'], message: 'A created event has all four fields.' })
    }
    if (fields.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['changes'], message: 'An event has at least one change.' })
    }
    if (event.type === 'request.undone' && event.undoes === undefined) {
      ctx.addIssue({ code: 'custom', path: ['undoes'], message: 'An undone event has undoes.' })
    }
    if (event.undoes !== undefined && event.type !== 'request.undone') {
      ctx.addIssue({ code: 'custom', path: ['undoes'], message: 'Only an undone event has undoes.' })
    }
  })

export type Event = z.infer<typeof eventSchema>
