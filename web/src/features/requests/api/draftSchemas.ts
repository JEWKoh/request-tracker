import { z } from 'zod'
import { assigneeSchema, eventSchema, prioritySchema, statusSchema, titleSchema } from './schemas'

// web keeps its own copy of the draft contract of history (design 2.2 and 2.3 of Part 5).
// Every schema is strict, so a response with an unknown field is rejected.

export const fieldsSchema = z.strictObject({
  title: titleSchema,
  priority: prioritySchema,
  status: statusSchema,
  assignee: assigneeSchema,
})

export const draftSchema = z.strictObject({
  id: z.uuid(),
  requestId: z.uuid(),
  branchEventId: z.uuid(),
  values: fieldsSchema,
  merged: z.boolean(),
})

// `event` is null when the merge had nothing to apply.
export const mergeResponseSchema = z.strictObject({
  draft: draftSchema,
  event: eventSchema.nullable(),
})

// `mine` is the value on the draft and `theirs` is the value on the live request. Each field has its own
// value schema, so a value of the wrong type for its field is rejected.
function conflictOf<F extends string, V extends z.ZodType>(field: F, value: V) {
  return z.strictObject({ field: z.literal(field), mine: value, theirs: value })
}

export const conflictSchema = z.discriminatedUnion('field', [
  conflictOf('title', titleSchema),
  conflictOf('priority', prioritySchema),
  conflictOf('status', statusSchema),
  conflictOf('assignee', assigneeSchema),
])

// The 409 body that lists the conflicting fields. The ordinary ApiError schema is strict, so it
// rejects the `conflicts` key and this schema is tried first.
export const conflictErrorSchema = z.strictObject({
  error: z.strictObject({
    code: z.literal('conflict'),
    message: z.string(),
    conflicts: z.array(conflictSchema).min(1),
  }),
})

const userActorSchema = z.enum(['Alice', 'Bob'])

export const createDraftInputSchema = z.strictObject({
  actor: userActorSchema,
  eventId: z.uuid(),
})

const choiceSchema = z.enum(['mine', 'theirs'])

export const resolutionsSchema = z.strictObject({
  title: choiceSchema.optional(),
  priority: choiceSchema.optional(),
  status: choiceSchema.optional(),
  assignee: choiceSchema.optional(),
})

export const mergeDraftInputSchema = z.strictObject({
  actor: userActorSchema,
  resolutions: resolutionsSchema.optional(),
})

export type Draft = z.infer<typeof draftSchema>
export type MergeResponse = z.infer<typeof mergeResponseSchema>
export type Conflict = z.infer<typeof conflictSchema>
export type Resolutions = z.infer<typeof resolutionsSchema>
export type CreateDraftInput = z.infer<typeof createDraftInputSchema>
export type MergeDraftInput = z.infer<typeof mergeDraftInputSchema>
