import { backoff } from '../lib/backoff'
import type { ConnectionState, LiveConnection } from './LiveConnection'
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

export class WebSocketSource implements LiveEventSource, LiveConnection {
  // The state of the connection, for the status bar. It is only ever changed by a subscription that is active.
  private state: ConnectionState = 'checking'
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly url: string,
    private readonly deps: WebSocketSourceDeps,
  ) {}

  getConnection = (): ConnectionState => this.state

  subscribeConnection = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private setState(next: ConnectionState): void {
    if (this.state === next) return
    this.state = next
    for (const listener of [...this.listeners]) listener()
  }

  // The socket opens here and not in the constructor, so a server render opens nothing.
  subscribe(handlers: LiveEventHandlers): () => void {
    const { createSocket, setTimer, clearTimer, random } = this.deps
    let active = true
    let attempt = 0
    let socket: SocketLike | undefined
    let timer: unknown
    this.setState('checking')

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
        this.setState('down')
        return scheduleReconnect()
      }
      socket.onopen = () => {
        if (!active) return
        attempt = 0
        this.setState('up')
        handlers.onOpen()
      }
      socket.onmessage = (event) => {
        if (active) handlers.onMessage(event.data)
      }
      socket.onclose = () => {
        if (active) this.setState('down')
        scheduleReconnect()
      }
    }

    connect()

    return () => {
      active = false
      clearTimer(timer)
      socket?.close()
    }
  }
}
