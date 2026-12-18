import { DemoClient, type DemoChannel } from './DemoClient'
import { HttpClient } from './HttpClient'
import type { TrackerClient } from './TrackerClient'

// Reading window.localStorage can throw, for example when the browser blocks storage.
// During the static export's server-side render there is no window, so the demo starts in memory.
function browserStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

// NEXT_PUBLIC_DEMO is read as a literal property so that Next.js can inline it at build time.
export function createTrackerClient(channel?: DemoChannel): TrackerClient {
  if (process.env.NEXT_PUBLIC_DEMO === 'true') return new DemoClient(browserStorage(), channel)

  const historyUrl = process.env.NEXT_PUBLIC_HISTORY_URL
  if (!historyUrl) throw new Error('NEXT_PUBLIC_HISTORY_URL is not set. Copy web/.env.example to web/.env.')
  // Wrapped so that fetch is called without HttpClient as `this`, which browsers reject.
  return new HttpClient(historyUrl, (input, init) => fetch(input, init))
}
