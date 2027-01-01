import { useQuery } from '@tanstack/react-query'
import { eventsQueryKey } from '../../../shared/lib/eventsQueryKey'
import { useTrackerClient } from '../../requests'

export { eventsQueryKey }

export function useEvents(requestId: string | null) {
  const client = useTrackerClient()
  return useQuery({
    queryKey: eventsQueryKey(requestId ?? ''),
    queryFn: () => client.listEvents(requestId ?? ''),
    enabled: requestId !== null,
  })
}
