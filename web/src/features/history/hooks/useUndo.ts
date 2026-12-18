import { useMutation, useQueryClient } from '@tanstack/react-query'
import { requestsQueryKey, TrackerError, useTrackerClient } from '../../requests'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { eventsQueryKey } from './useEvents'

// Undo is not optimistic: the UI changes only after history has answered.
export function useUndo() {
  const client = useTrackerClient()
  const queryClient = useQueryClient()
  const viewingAs = useUiStore((state) => state.viewingAs)

  return useMutation({
    mutationFn: (requestId: string) => client.undo(requestId, { actor: viewingAs }),
    onSuccess: (_event, requestId) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: requestsQueryKey }),
        queryClient.invalidateQueries({ queryKey: eventsQueryKey(requestId) }),
      ]),
    onError: (error) => {
      // The call may have succeeded on the server, so the list is refetched.
      if (error instanceof TrackerError && error.kind === 'invalid_response') {
        void queryClient.invalidateQueries({ queryKey: requestsQueryKey })
      }
    },
  })
}
