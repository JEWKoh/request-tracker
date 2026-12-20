import type { Conflict } from './draft.js'

export class NotFoundError extends Error {}

// A draft, or the event that a draft is branched from, does not exist.
export class DraftNotFoundError extends NotFoundError {}

// A merge with conflicting fields that have no resolution. It carries every conflicting field.
export class MergeConflictError extends Error {
  constructor(readonly conflicts: Conflict[]) {
    super('Some fields changed on both sides.')
  }
}

// An edit or a merge of a draft that is already merged.
export class DraftConflictError extends Error {}

// Every field in an edit already has the requested value.
export class NoOpChangeError extends Error {}

export class NothingToUndoError extends Error {}

// The workflow caller asked for a change it is not permitted to make.
export class ForbiddenError extends Error {}

// A workflow write on a request that is no longer high priority and unassigned.
export class PreconditionFailedError extends Error {}
