import { describe, expect, it, vi } from 'vitest'
import { fakeChannelPair } from '../../requests/testing'
import { BroadcastChannelSource } from './BroadcastChannelSource'

describe('BroadcastChannelSource', () => {
  it('T-2.68 passes the data of each message event to onMessage unchanged', async () => {
    const [sender, receiver] = fakeChannelPair()
    const handlers = { onMessage: vi.fn(), onOpen: vi.fn() }
    new BroadcastChannelSource(receiver).subscribe(handlers)
    const object = { not: 'a string' }

    sender.postMessage('{"seq":1}')
    sender.postMessage(object)
    sender.postMessage(42)

    await vi.waitFor(() => expect(handlers.onMessage).toHaveBeenCalledTimes(3))
    expect(handlers.onMessage.mock.calls).toEqual([['{"seq":1}'], [object], [42]])
    expect(handlers.onMessage.mock.calls[1]?.[0]).toBe(object)
  })

  it('T-2.68 never calls onOpen', async () => {
    const [sender, receiver] = fakeChannelPair()
    const handlers = { onMessage: vi.fn(), onOpen: vi.fn() }
    new BroadcastChannelSource(receiver).subscribe(handlers)

    sender.postMessage('x')
    await vi.waitFor(() => expect(handlers.onMessage).toHaveBeenCalled())

    expect(handlers.onOpen).not.toHaveBeenCalled()
  })

  it('T-2.68 stops passing messages after unsubscribe', async () => {
    const [sender, receiver] = fakeChannelPair()
    const handlers = { onMessage: vi.fn(), onOpen: vi.fn() }
    const unsubscribe = new BroadcastChannelSource(receiver).subscribe(handlers)

    unsubscribe()
    sender.postMessage('late')
    await new Promise<void>((resolve) => queueMicrotask(resolve))
    await new Promise<void>((resolve) => queueMicrotask(resolve))

    expect(handlers.onMessage).not.toHaveBeenCalled()
  })

  it('T-2.68 does not send anything on the channel', () => {
    const [sender, receiver] = fakeChannelPair()

    new BroadcastChannelSource(receiver).subscribe({ onMessage: vi.fn(), onOpen: vi.fn() })()

    expect(receiver.posted).toEqual([])
    expect(sender.posted).toEqual([])
  })
})
