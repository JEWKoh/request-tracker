import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import type { Request } from '../api/schemas'
import { TrackerError } from '../api/TrackerClient'
import { useTrackerClient } from '../api/TrackerClientProvider'
import { requestsQueryKey } from './useRequests'

// Create is not optimistic: the new request appears only after history has answered.
export function useCreateRequest() {
  const client = useTrackerClient()
  const queryClient = useQueryClient()
  const viewingAs = useUiStore((state) => state.viewingAs)

  return useMutation({
    mutationFn: (input: { title: string; priority: Request['priority'] }) =>
      client.createRequest({ ...input, actor: viewingAs }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: requestsQueryKey }),
    onError: (error) => {
      // The call may have succeeded on the server, so the list is refetched.
      if (error instanceof TrackerError && error.kind === 'invalid_response') {
        void queryClient.invalidateQueries({ queryKey: requestsQueryKey })
      }
    },
  })
}
