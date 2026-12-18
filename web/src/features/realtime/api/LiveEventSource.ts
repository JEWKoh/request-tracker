export type LiveEventHandlers = {
  // The raw message data. It is untrusted, and handleLiveMessage validates it.
  onMessage(data: unknown): void
  // Runs on every successful connection, including the first.
  onOpen(): void
}

// Where live events come from: the WebSocket, or BroadcastChannel in demo mode.
export interface LiveEventSource {
  subscribe(handlers: LiveEventHandlers): () => void
}
