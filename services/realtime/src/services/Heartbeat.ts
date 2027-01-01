import { WebSocket } from 'ws'
import type { BroadcastClient, Broadcaster } from './Broadcaster.js'

export const HEARTBEAT_INTERVAL_MS = 30_000

export type HeartbeatTimers = {
  setInterval(callback: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
}

export type HeartbeatOptions = { intervalMs: number; timers: HeartbeatTimers }

const realOptions: HeartbeatOptions = {
  intervalMs: HEARTBEAT_INTERVAL_MS,
  timers: { setInterval: (callback, ms) => setInterval(callback, ms), clearInterval: (handle) => clearInterval(handle as NodeJS.Timeout) },
}

// Pings every connected client each interval and terminates one that sent no pong since the last ping.
export class Heartbeat {
  private readonly answered = new Set<BroadcastClient>()
  private handle: unknown
  private running = false

  constructor(
    private readonly broadcaster: Broadcaster,
    private readonly options: HeartbeatOptions = realOptions,
  ) {}

  // A new client counts as answered, so it gets one full interval to answer its first ping.
  add(client: BroadcastClient): void {
    this.answered.add(client)
  }

  pong(client: BroadcastClient): void {
    this.answered.add(client)
  }

  // Called when a client disconnects, so nothing is kept for a closed socket.
  remove(client: BroadcastClient): void {
    this.answered.delete(client)
  }

  get tracked(): number {
    return this.answered.size
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.handle = this.options.timers.setInterval(() => this.tick(), this.options.intervalMs)
  }

  // The timer is not unref'd: it is cleared here, on close, so nothing is left running.
  stop(): void {
    if (!this.running) return
    this.running = false
    this.options.timers.clearInterval(this.handle)
    this.answered.clear()
  }

  private tick(): void {
    for (const client of [...this.broadcaster.clients()]) {
      if (client.readyState !== WebSocket.OPEN) continue
      if (!this.answered.has(client)) {
        this.broadcaster.remove(client)
        client.terminate()
        continue
      }
      this.answered.delete(client)
      try {
        client.ping()
      } catch {
        this.broadcaster.remove(client)
        client.terminate()
      }
    }
  }
}
