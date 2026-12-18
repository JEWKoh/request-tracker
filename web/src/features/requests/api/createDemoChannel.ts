import type { DemoChannel } from './DemoClient'

export const DEMO_CHANNEL_NAME = 'request-tracker:demo:events'

// One channel per tab, created once and shared by DemoClient and the live source. A channel never
// receives its own messages. There is none outside demo mode, during the static export's
// server render, or in a browser without BroadcastChannel.
// NEXT_PUBLIC_DEMO is read as a literal property so that Next.js can inline it at build time.
export function createDemoChannel(): (DemoChannel & BroadcastChannel) | undefined {
  if (process.env.NEXT_PUBLIC_DEMO !== 'true') return undefined
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return undefined
  try {
    return new BroadcastChannel(DEMO_CHANNEL_NAME)
  } catch {
    return undefined
  }
}
