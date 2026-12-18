import { z } from 'zod'

const actor = z.enum(['Alice', 'Bob'])
const title = z.string().trim().min(1).max(200)
const priority = z.enum(['low', 'normal', 'high'])
const status = z.enum(['open', 'in_progress', 'done'])
const assignee = z.string().trim().min(1).max(50).nullable()

export const createRequestBody = z.strictObject({
  title,
  priority: priority.optional(),
  actor,
})

export const updateRequestBody = z.strictObject({
  actor,
  changes: z
    .strictObject({
      title: title.optional(),
      priority: priority.optional(),
      status: status.optional(),
      assignee: assignee.optional(),
    })
    .refine((changes) => Object.keys(changes).length > 0),
})

export const undoBody = z.strictObject({ actor })

export const requestId = z.uuid()
