import { z } from 'zod'

// web keeps its own copy of the data contract in SPEC.md section 5.
// Every schema is strict, so a response with an unknown field is rejected.

export const prioritySchema = z.enum(['low', 'normal', 'high'])
export const statusSchema = z.enum(['open', 'in_progress', 'done'])
export const TITLE_MAX_LENGTH = 200
export const titleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required.')
  .max(TITLE_MAX_LENGTH, 'Title must be 200 characters or fewer.')
export const assigneeSchema = z
  .string()
  .trim()
  .min(1)
  .max(50, 'Assignee must be 50 characters or fewer.')
  .nullable()

export const requestSchema = z.strictObject({
  id: z.uuid(),
  title: titleSchema,
  priority: prioritySchema,
  status: statusSchema,
  assignee: assigneeSchema,
})

const fields = {
  title: titleSchema,
  priority: prioritySchema,
  status: statusSchema,
  assignee: assigneeSchema,
}

const eventBase = {
  id: z.uuid(),
  seq: z.int().positive(),
  requestId: z.uuid(),
  actor: z.enum(['Alice', 'Bob', 'workflow']),
  at: z.iso.datetime(),
}

export const eventSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...eventBase, type: z.literal('request.created'), changes: z.strictObject(fields) }),
  z.strictObject({ ...eventBase, type: z.literal('request.updated'), changes: z.strictObject(fields).partial() }),
  z.strictObject({
    ...eventBase,
    type: z.literal('request.undone'),
    changes: z.strictObject(fields).partial(),
    undoes: z.uuid(),
  }),
])

export const eventListSchema = z.array(eventSchema)

export const listRequestsResponseSchema = z.strictObject({
  requests: z.array(requestSchema),
  lastSeq: z.int().nonnegative(),
})

export const apiErrorSchema = z.strictObject({
  error: z.strictObject({ code: z.string(), message: z.string() }),
})

// The browser may only send as Alice or Bob. Only the history service can record 'workflow'.
const userActorSchema = z.enum(['Alice', 'Bob'])

export const createRequestInputSchema = z.strictObject({
  title: titleSchema,
  priority: prioritySchema.optional(),
  actor: userActorSchema,
})

export const updateRequestInputSchema = z.strictObject({
  actor: userActorSchema,
  changes: z
    .strictObject({
      title: titleSchema.optional(),
      priority: prioritySchema.optional(),
      status: statusSchema.optional(),
      assignee: assigneeSchema.optional(),
    })
    .refine((changes) => Object.keys(changes).length > 0),
})

export const undoInputSchema = z.strictObject({ actor: userActorSchema })

export type Request = z.infer<typeof requestSchema>
export type Event = z.infer<typeof eventSchema>
export type ListRequestsResponse = z.infer<typeof listRequestsResponseSchema>
export type CreateRequestInput = z.infer<typeof createRequestInputSchema>
export type UpdateRequestInput = z.infer<typeof updateRequestInputSchema>
export type UndoInput = z.infer<typeof undoInputSchema>
