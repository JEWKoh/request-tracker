// BroadcastChannel stand-ins for tests. They are test-only.

type MessageListener = (event: MessageEvent) => void

// A channel that records what is posted. When linked to a peer, the peer receives each message
// as a `message` event a moment later, like a channel in another tab.
export class FakeChannel {
  readonly posted: unknown[] = []
  peer: FakeChannel | undefined
  private readonly listeners = new Set<MessageListener>()

  addEventListener(_type: 'message', listener: MessageListener): void {
    this.listeners.add(listener)
  }

  removeEventListener(_type: 'message', listener: MessageListener): void {
    this.listeners.delete(listener)
  }

  postMessage(message: unknown): void {
    this.posted.push(message)
    const peer = this.peer
    if (peer) queueMicrotask(() => peer.receive(message))
  }

  private receive(data: unknown): void {
    for (const listener of [...this.listeners]) listener(new MessageEvent('message', { data }))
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
