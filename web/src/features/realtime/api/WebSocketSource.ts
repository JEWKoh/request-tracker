import { backoff } from '../lib/backoff'
import type { LiveEventHandlers, LiveEventSource } from './LiveEventSource'

// The part of a WebSocket that the source uses. There is no `send`: the connection is receive only.
export interface SocketLike {
  onopen: ((event: Event) => unknown) | null
  onmessage: ((event: MessageEvent) => unknown) | null
  onclose: ((event: CloseEvent) => unknown) | null
  close(): void
}

// Everything with side effects is injected, so tests control sockets, timers and randomness.
export type WebSocketSourceDeps = {
  createSocket: (url: string) => SocketLike
  setTimer: (callback: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
  random: () => number
}

export class WebSocketSource implements LiveEventSource {
  constructor(
    private readonly url: string,
    private readonly deps: WebSocketSourceDeps,
  ) {}

  // The socket opens here and not in the constructor, so a server render opens nothing.
  subscribe(handlers: LiveEventHandlers): () => void {
    const { createSocket, setTimer, clearTimer, random } = this.deps
    let active = true
    let attempt = 0
    let socket: SocketLike | undefined
    let timer: unknown

    // A failed attempt and a lost connection both end in a close, so both come here.
    const scheduleReconnect = () => {
      if (!active) return
      timer = setTimer(connect, backoff(attempt, random))
      attempt += 1
    }

    const connect = () => {
      try {
        socket = createSocket(this.url)
      } catch {
        return scheduleReconnect()
      }
      socket.onopen = () => {
        if (!active) return
        attempt = 0
        handlers.onOpen()
      }
      socket.onmessage = (event) => {
        if (active) handlers.onMessage(event.data)
      }
      socket.onclose = scheduleReconnect
    }

    connect()

    return () => {
      active = false
      clearTimer(timer)
      socket?.close()
    }
  }
}
