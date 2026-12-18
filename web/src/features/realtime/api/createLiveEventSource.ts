import type { LiveEventSource } from './LiveEventSource'
import { WebSocketSource } from './WebSocketSource'

const noSource: LiveEventSource = { subscribe: () => () => {} }

// NEXT_PUBLIC_DEMO and NEXT_PUBLIC_REALTIME_URL are read as literal properties so that
// Next.js can inline them at build time.
export function createLiveEventSource(): LiveEventSource {
  // Demo mode has no services, and never opens a WebSocket.
  if (process.env.NEXT_PUBLIC_DEMO === 'true') return noSource

  const realtimeUrl = process.env.NEXT_PUBLIC_REALTIME_URL
  if (!realtimeUrl) throw new Error('NEXT_PUBLIC_REALTIME_URL is not set. Copy web/.env.example to web/.env.')
  const url = new URL('/ws', realtimeUrl).href
  return new WebSocketSource(url, {
    createSocket: (socketUrl) => new WebSocket(socketUrl),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    random: () => Math.random(),
  })
}
