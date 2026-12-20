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

const changes = z
  .strictObject({
    title: title.optional(),
    priority: priority.optional(),
    status: status.optional(),
    assignee: assignee.optional(),
  })
  .refine((changes) => Object.keys(changes).length > 0)

export const updateRequestBody = z.strictObject({ actor, changes })

// The body that the workflow token may send. The actor comes from the token, never from the body.
export const workflowUpdateBody = z.strictObject({ changes })

export const undoBody = z.strictObject({ actor })

export const createDraftBody = z.strictObject({ actor, eventId: z.uuid() })

// A draft takes the same edits as a request.
export const updateDraftBody = updateRequestBody

// Only the choice per field. A value is never accepted, and neither is a list of conflicts.
const resolution = z.enum(['mine', 'theirs'])
const resolutions = z.strictObject({
  title: resolution.optional(),
  priority: resolution.optional(),
  status: resolution.optional(),
  assignee: resolution.optional(),
})

export const mergeDraftBody = z.strictObject({ actor, resolutions: resolutions.optional() })

export const draftId = z.uuid()

export const requestId = z.uuid()
