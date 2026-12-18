export class NotFoundError extends Error {}

// Every field in an edit already has the requested value.
export class NoOpChangeError extends Error {}

export class NothingToUndoError extends Error {}

// The workflow caller asked for a change it is not permitted to make.
export class ForbiddenError extends Error {}

// A workflow write on a request that is no longer high priority and unassigned.
export class PreconditionFailedError extends Error {}
