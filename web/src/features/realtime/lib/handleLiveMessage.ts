import { eventSchema, type Event } from '../../requests/api/schemas'

export type LiveMessageResult =
  | { kind: 'invalid' }
  | { kind: 'not_ready' }
  | { kind: 'duplicate' }
  | { kind: 'gap' }
  | { kind: 'apply'; event: Event }

// The one code path for every live message, from the WebSocket and from BroadcastChannel.
// The data is untrusted: it is parsed and validated first, and anything that fails is discarded.
// `appliedSeq` is the highest seq the cache reflects, or undefined while the list has not loaded.
export function handleLiveMessage(data: unknown, appliedSeq: number | undefined): LiveMessageResult {
  if (typeof data !== 'string') return { kind: 'invalid' }
  let json: unknown
  try {
    json = JSON.parse(data)
  } catch {
    return { kind: 'invalid' }
  }
  const parsed = eventSchema.safeParse(json)
  if (!parsed.success) return { kind: 'invalid' }

  // The list fetch will include this event, so there is nothing to do yet.
  if (appliedSeq === undefined) return { kind: 'not_ready' }
  const event = parsed.data
  if (event.seq <= appliedSeq) return { kind: 'duplicate' }
  if (event.seq === appliedSeq + 1) return { kind: 'apply', event }
  return { kind: 'gap' }
}
