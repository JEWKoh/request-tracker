import { z } from 'zod'
import type { DraftRecord } from '../domain/draft.js'

// Stored trimmed, so a value that changes when trimmed is not accepted. The same field rules as eventSchema.
const trimmed = (value: string) => value === value.trim()

const title = z.string().min(1).max(200).refine(trimmed)
const priority = z.enum(['low', 'normal', 'high'])
const status = z.enum(['open', 'in_progress', 'done'])
const assignee = z.string().min(1).max(50).refine(trimmed).nullable()

const allFields = z.strictObject({ title, priority, status, assignee })
const someFields = allFields.partial().refine((changes) => Object.keys(changes).length > 0)

// A draft is only ever made and edited by a browser, so the actor is never workflow.
const base = { draftId: z.uuid(), actor: z.enum(['Alice', 'Bob']), at: z.iso.datetime() }

// Checks each line read from drafts.jsonl. A line that fails is corrupt.
export const draftRecordSchema: z.ZodType<DraftRecord> = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('created'), requestId: z.uuid(), branchEventId: z.uuid(), values: allFields }),
  z.strictObject({ ...base, kind: z.literal('edited'), changes: someFields }),
  z.strictObject({ ...base, kind: z.literal('merged'), eventId: z.uuid().nullable() }),
])
