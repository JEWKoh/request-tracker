import type { LiveEventHandlers, LiveEventSource } from '../api/LiveEventSource'

// A live event source that a test drives by hand. It is test-only.
export function createFakeLiveSource() {
  let handlers: LiveEventHandlers | null = null
  const source: LiveEventSource = {
    subscribe(next) {
      handlers = next
      return () => {
        handlers = null
      }
    },
  }
  return {
    source,
    // Delivers a message as the WebSocket or channel would. The data may be anything.
    emit: (data: unknown) => handlers?.onMessage(data),
    open: () => handlers?.onOpen(),
    isSubscribed: () => handlers !== null,
  }
}
