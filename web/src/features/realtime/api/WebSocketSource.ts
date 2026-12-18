import type { LiveEventHandlers, LiveEventSource } from './LiveEventSource'

// The part of a WebSocket that the source uses. There is no `send`: the connection is receive only.
export interface SocketLike {
  onopen: ((event: Event) => unknown) | null
  onmessage: ((event: MessageEvent) => unknown) | null
  close(): void
}

export type WebSocketSourceDeps = {
  createSocket: (url: string) => SocketLike
}

export class WebSocketSource implements LiveEventSource {
  constructor(
    private readonly url: string,
    private readonly deps: WebSocketSourceDeps,
  ) {}

  // The socket opens here and not in the constructor, so a server render opens nothing.
  subscribe(handlers: LiveEventHandlers): () => void {
    let active = true
    const socket = this.deps.createSocket(this.url)
    socket.onopen = () => {
      if (active) handlers.onOpen()
    }
    socket.onmessage = (event) => {
      if (active) handlers.onMessage(event.data)
    }
    return () => {
      active = false
      socket.close()
    }
  }
}
