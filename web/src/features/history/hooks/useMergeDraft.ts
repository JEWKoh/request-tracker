import { queryOptions, skipToken, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useUiStore, type DraftRef } from '../../../shared/hooks/useUiStore'
import { requestsQueryKey, useDraftClient, type Conflict, type Resolutions } from '../../requests'
import { eventsQueryKey } from './useEvents'

// The conflicting fields that history last reported for a draft. They are server state, so TanStack Query
// holds them. `round` counts the answers, so the screen starts again, with no choices, for each new list.
// It is null while no conflict screen is open for the draft.
export type ConflictState = { round: number; conflicts: Conflict[] }

export const conflictsQueryKey = (draftId: string) => ['draft-conflicts', draftId] as const

const conflictQuery = (draftId: string) =>
  queryOptions<ConflictState | null>({
    queryKey: conflictsQueryKey(draftId),
    queryFn: skipToken,
    initialData: null,
    staleTime: Infinity,
    gcTime: Infinity,
  })

export function useConflictState(draftId: string) {
  const queryClient = useQueryClient()
  const { data } = useQuery(conflictQuery(draftId))
  return { state: data, close: () => queryClient.setQueryData<ConflictState | null>(conflictsQueryKey(draftId), null) }
}

// True while a conflict screen is open for any of the drafts. The panel uses it to keep a second screen from opening.
export function useIsAnyConflictOpen(draftIds: string[]): boolean {
  return useQueries({ queries: draftIds.map(conflictQuery), combine: (results) => results.some((result) => result.data != null) })
}

export type MergeVariables = { draft: DraftRef; resolutions?: Resolutions }

// Merging is not optimistic: the list and the history change only after history has answered. A merge with
// conflicting fields is a result, not an error, and it opens the conflict screen.
export function useMergeDraft() {
  const client = useDraftClient()
  const queryClient = useQueryClient()
  const viewingAs = useUiStore((state) => state.viewingAs)
  const removeDraft = useUiStore((state) => state.removeDraft)

  return useMutation({
    mutationFn: async ({ draft, resolutions }: MergeVariables) => {
      if (!client) throw new Error('There is no draft client.')
      return client.mergeDraft(draft.draftId, resolutions ? { actor: viewingAs, resolutions } : { actor: viewingAs })
    },
    onSuccess: (result, { draft }) => {
      const key = conflictsQueryKey(draft.draftId)
      if (result.kind === 'conflict') {
        queryClient.setQueryData<ConflictState | null>(key, (previous) => ({
          round: (previous?.round ?? 0) + 1,
          conflicts: result.conflicts,
        }))
        return
      }
      queryClient.setQueryData<ConflictState | null>(key, null)
      removeDraft(draft.draftId)
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: requestsQueryKey }),
        queryClient.invalidateQueries({ queryKey: eventsQueryKey(draft.requestId) }),
      ])
    },
  })
}
