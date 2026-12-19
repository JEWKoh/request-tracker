import { useQuery } from '@tanstack/react-query'
import type { ServiceState } from '../api/HealthClient'
import { useHealthClients } from '../api/HealthClientsProvider'

export const HEALTH_POLL_MS = 5000

// Server state in TanStack Query, shared by every reader of the same service. isUp never throws, so
// there is nothing to retry: the next check is the 5-second refetch.
export function useServiceHealth(name: 'history' | 'workflow'): ServiceState {
  const clients = useHealthClients()
  const { data } = useQuery({
    queryKey: ['health', name],
    queryFn: () => (clients ? clients[name].isUp() : false),
    retry: false,
    refetchInterval: HEALTH_POLL_MS,
    enabled: clients !== null,
  })
  if (data === undefined) return 'checking'
  return data ? 'up' : 'down'
}
