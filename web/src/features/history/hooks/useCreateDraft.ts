import { useMutation } from '@tanstack/react-query'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { useDraftClient } from '../../requests'

// Creating a draft is not optimistic: the page keeps a reference only after history has answered.
// The call is made only where a draft client exists, so the missing-client error is a guard.
export function useCreateDraft(requestId: string) {
  const client = useDraftClient()
  const viewingAs = useUiStore((state) => state.viewingAs)
  const addDraft = useUiStore((state) => state.addDraft)

  return useMutation({
    mutationFn: async (eventId: string) => {
      if (!client) throw new Error('There is no draft client.')
      return client.createDraft(requestId, { actor: viewingAs, eventId })
    },
    onSuccess: (draft) => addDraft({ draftId: draft.id, requestId: draft.requestId, branchEventId: draft.branchEventId }),
  })
}
