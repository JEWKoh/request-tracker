import type { DraftClient } from './DraftClient'
import { HttpClient } from './HttpClient'

// Demo mode has no drafts, so it has no client. NEXT_PUBLIC_DEMO is read as a literal property so that
// Next.js can inline it at build time.
export function createDraftClient(): DraftClient | null {
  if (process.env.NEXT_PUBLIC_DEMO === 'true') return null

  const historyUrl = process.env.NEXT_PUBLIC_HISTORY_URL
  if (!historyUrl) throw new Error('NEXT_PUBLIC_HISTORY_URL is not set. Copy web/.env.example to web/.env.')
  // Wrapped so that fetch is called without HttpClient as `this`, which browsers reject.
  return new HttpClient(historyUrl, (input, init) => fetch(input, init))
}
