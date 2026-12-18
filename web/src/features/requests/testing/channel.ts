// BroadcastChannel stand-ins for tests. They are test-only.

// A channel that records what is posted. When linked to a peer, the peer receives each message
// as a `message` event a moment later, like a channel in another tab.
export class FakeChannel extends EventTarget {
  readonly posted: unknown[] = []
  peer: FakeChannel | undefined

  postMessage(message: unknown): void {
    this.posted.push(message)
    const peer = this.peer
    if (peer) queueMicrotask(() => peer.dispatchEvent(new MessageEvent('message', { data: message })))
  }
}

// Two channels as in two tabs: a message posted on one arrives on the other, never on itself.
export function fakeChannelPair(): [FakeChannel, FakeChannel] {
  const first = new FakeChannel()
  const second = new FakeChannel()
  first.peer = second
  second.peer = first
  return [first, second]
}
