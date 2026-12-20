import type { Conflict, CreateDraftInput, Draft, MergeDraftInput, MergeResponse } from './draftSchemas'

// The result of a merge call. A merge with conflicting fields that have no resolution is not an error, so
// it is a result of its own. Every other failure is a TrackerError.
export type MergeResult = ({ kind: 'merged' } & MergeResponse) | { kind: 'conflict'; conflicts: Conflict[] }

// The draft calls of history. They are separate from TrackerClient, which has one method per request
// endpoint and which DemoClient implements. Demo mode has no drafts, so it has no DraftClient.
export interface DraftClient {
  createDraft(requestId: string, input: CreateDraftInput): Promise<Draft>
  mergeDraft(draftId: string, input: MergeDraftInput): Promise<MergeResult>
}
