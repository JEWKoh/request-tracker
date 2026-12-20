import { useCallback, useSyncExternalStore } from 'react'
import { isLiveConnection, type ConnectionState } from '../api/LiveConnection'
import { useLiveEventSource } from '../api/LiveEventSourceProvider'

const CHECKING: ConnectionState = 'checking'
const stopNothing = () => {}

// The state of the live connection, read from the source that useLiveEvents listens to. The state lives in
// the source and not in React. A source with no connection to lose, such as BroadcastChannel in demo mode,
// is always checking.
export function useLiveConnection(): ConnectionState {
  const source = useLiveEventSource()
  const connection = isLiveConnection(source) ? source : undefined
  const subscribe = useCallback((listener: () => void) => connection?.subscribeConnection(listener) ?? stopNothing, [connection])
  const getSnapshot = useCallback(() => connection?.getConnection() ?? CHECKING, [connection])
  return useSyncExternalStore(subscribe, getSnapshot, () => CHECKING)
}
