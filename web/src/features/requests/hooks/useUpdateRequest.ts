import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { eventsQueryKey } from '../../../shared/lib/eventsQueryKey'
import type { ListRequestsResponse, UpdateRequestInput } from '../api/schemas'
import { useTrackerClient } from '../api/TrackerClientProvider'
import { requestsQueryKey } from './useRequests'

type Variables = { id: string; changes: UpdateRequestInput['changes'] }

// Edit is optimistic: the list shows the new values at once, and goes back to the
// previous values if history rejects the change or the call fails.
export function useUpdateRequest() {
  const client = useTrackerClient()
  const queryClient = useQueryClient()
  const viewingAs = useUiStore((state) => state.viewingAs)

  return useMutation({
    mutationFn: ({ id, changes }: Variables) => client.updateRequest(id, { actor: viewingAs, changes }),
    onMutate: async ({ id, changes }) => {
      await queryClient.cancelQueries({ queryKey: requestsQueryKey })
      const previous = queryClient.getQueryData<ListRequestsResponse>(requestsQueryKey)
      if (previous) {
        queryClient.setQueryData<ListRequestsResponse>(requestsQueryKey, {
          ...previous,
          requests: previous.requests.map((request) => (request.id === id ? { ...request, ...changes } : request)),
        })
      }
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(requestsQueryKey, context.previous)
    },
    onSettled: (_data, _error, { id }) => {
      void queryClient.invalidateQueries({ queryKey: requestsQueryKey })
      void queryClient.invalidateQueries({ queryKey: eventsQueryKey(id) })
    },
  })
}
