import { useQuery } from '@tanstack/react-query'
import { useTrackerClient } from '../../requests'

export const eventsQueryKey = (requestId: string) => ['events', requestId] as const

export function useEvents(requestId: string | null) {
  const client = useTrackerClient()
  return useQuery({
    queryKey: eventsQueryKey(requestId ?? ''),
    queryFn: () => client.listEvents(requestId ?? ''),
    enabled: requestId !== null,
  })
}
