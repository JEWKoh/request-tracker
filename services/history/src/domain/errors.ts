import type { Conflict } from './draft.js'

// The body of every non-2xx response (SPEC.md section 5). It lives here so that the stores can throw a typed one.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    // Only on a 409 conflict, for a merge with conflicting fields (SPEC.md section 5).
    readonly conflicts?: Conflict[],
  ) {
    super(message)
  }
}

// A store that cannot be written until history restarts. A known error, so the error handler does not log each
// refused write. The cause is logged once, where it happened.
export class StoreUnavailableError extends ApiError {
  constructor() {
    super(500, 'internal_error', 'Something went wrong.')
  }
}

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
