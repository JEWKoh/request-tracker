import type { LiveConnection, ConnectionState } from '../api/LiveConnection'
import type { LiveEventSource } from '../api/LiveEventSource'

// A live source with a connection state that a test changes by hand. It is test-only.
export function createFakeConnectionSource(initial: ConnectionState = 'checking') {
  let state = initial
  const listeners = new Set<() => void>()
  const source: LiveEventSource & LiveConnection = {
    subscribe: () => () => {},
    getConnection: () => state,
    subscribeConnection(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return {
    source,
    setConnection(next: ConnectionState) {
      state = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}
