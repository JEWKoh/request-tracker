import { vi, type Mock } from 'vitest'
import type { Conflict, Draft, DraftClient, Event, MergeResult } from '../../requests'
import { REQUEST_A } from '../../requests/testing'

// Test-only stand-ins for the draft calls of history.

export const draftId = (n: number): string => `00000000-0000-4000-8000-d${String(n).padStart(11, '0')}`

export function draftFor(requestId: string, branchEventId: string, n = 1): Draft {
  return {
    id: draftId(n),
    requestId,
    branchEventId,
    values: { title: 'Fix login', priority: 'normal', status: 'open', assignee: null },
    merged: false,
  }
}

// A merge that history accepted. `event` is null when there was nothing to apply.
export function merged(event: Event | null = null, requestId = REQUEST_A): MergeResult {
  return { kind: 'merged', draft: { ...draftFor(requestId, event?.id ?? draftId(0)), merged: true }, event }
}

export function conflicted(...conflicts: Conflict[]): MergeResult {
  return { kind: 'conflict', conflicts }
}

export type FakeDraftClient = DraftClient & {
  createDraft: Mock<DraftClient['createDraft']>
  mergeDraft: Mock<DraftClient['mergeDraft']>
}

// createDraft answers with a new draft. Each mergeDraft call answers with the next response: a merge
// result, or an error to reject with. The last response repeats once the others are used, and the
// default is a merge with nothing to apply.
export function fakeDraftClient(...mergeResponses: Array<MergeResult | Error>): FakeDraftClient {
  let creates = 0
  let merges = 0
  const createDraft = vi.fn<DraftClient['createDraft']>(async (requestId, input) => draftFor(requestId, input.eventId, ++creates))
  const mergeDraft = vi.fn<DraftClient['mergeDraft']>(async () => {
    const response = mergeResponses[Math.min(merges++, mergeResponses.length - 1)] ?? merged()
    if (response instanceof Error) throw response
    return response
  })
  return { createDraft, mergeDraft }
}
