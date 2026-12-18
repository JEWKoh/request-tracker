import { useQuery } from '@tanstack/react-query'
import { useTrackerClient } from '../api/TrackerClientProvider'

export const requestsQueryKey = ['requests'] as const

export function useRequests() {
  const client = useTrackerClient()
  return useQuery({ queryKey: requestsQueryKey, queryFn: () => client.listRequests() })
}
