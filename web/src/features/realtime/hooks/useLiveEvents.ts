import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { eventsQueryKey } from '../../history'
import { requestsQueryKey, type ListRequestsResponse } from '../../requests'
import { useLiveEventSource } from '../api/LiveEventSourceProvider'
import { announcement } from '../lib/announcement'
import { applyEvent } from '../lib/applyEvent'
import { handleLiveMessage } from '../lib/handleLiveMessage'

// Listens for live events and keeps the TanStack Query cache in step with history.
// Nothing is copied into Zustand or state: the applied seq is read from the cache each time.
// It returns the text to announce for the latest applied event, which is UI state.
export function useLiveEvents(): string {
  const source = useLiveEventSource()
  const queryClient = useQueryClient()
  const [announced, setAnnounced] = useState('')

  useEffect(() => {
    // The refetch also replaces the applied seq with the lastSeq that history reports.
    const refetch = () => {
      void queryClient.invalidateQueries({ queryKey: requestsQueryKey })
      void queryClient.invalidateQueries({ queryKey: ['events'] })
    }

    return source.subscribe({
      onMessage: (data) => {
        // BREAK CHECK, never merged: ignore every message.
        if (data !== undefined) return
        const list = queryClient.getQueryData<ListRequestsResponse>(requestsQueryKey)
        const result = handleLiveMessage(data, list?.lastSeq)
        if (result.kind === 'gap') return refetch()
        if (result.kind !== 'apply' || !list) return

        const applied = applyEvent(list, result.event)
        if (!applied) return refetch()
        queryClient.setQueryData(requestsQueryKey, applied)
        // A fetch that started earlier may carry an older list, and would replace this one when it lands.
        if (queryClient.isFetching({ queryKey: requestsQueryKey }) > 0) {
          void queryClient.invalidateQueries({ queryKey: requestsQueryKey })
        }
        void queryClient.invalidateQueries({ queryKey: eventsQueryKey(result.event.requestId) })
        setAnnounced(announcement(result.event))
      },
      // On every connection, including the first. It catches up on what was missed while disconnected.
      onOpen: refetch,
    })
  }, [source, queryClient])

  return announced
}
