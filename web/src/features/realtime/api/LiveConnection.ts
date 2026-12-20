// checking is the state before the socket has opened or failed for the first time.
export type ConnectionState = 'checking' | 'up' | 'down'

// The connection state of a live event source that has a connection to lose. The status bar shows it.
export interface LiveConnection {
  getConnection(): ConnectionState
  // Tells the listener after each change. Returns the function that stops it.
  subscribeConnection(listener: () => void): () => void
}

export function isLiveConnection(source: object): source is LiveConnection {
  return 'getConnection' in source && 'subscribeConnection' in source
}
