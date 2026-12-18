import type { LiveEventHandlers, LiveEventSource } from './LiveEventSource'

// The part of a BroadcastChannel that the source uses. It only listens: the demo client posts.
export interface ChannelLike {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

// Demo mode's counterpart of WebSocketSource. Messages from other tabs are untrusted, and
// handleLiveMessage validates them like any other live message. There is no connection, so
// onOpen is never called.
export class BroadcastChannelSource implements LiveEventSource {
  constructor(private readonly channel: ChannelLike) {}

  subscribe(handlers: LiveEventHandlers): () => void {
    const listener = (event: MessageEvent) => handlers.onMessage(event.data)
    this.channel.addEventListener('message', listener)
    return () => this.channel.removeEventListener('message', listener)
  }
}
